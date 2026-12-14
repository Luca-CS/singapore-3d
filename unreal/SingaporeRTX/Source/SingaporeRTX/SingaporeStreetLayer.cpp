#include "SingaporeStreetLayer.h"
#include "SingaporeEnvironment.h"
#include "SingaporeMeshes.h"
#include "SingaporeRTX.h"

#include "Async/Async.h"
#include "Camera/PlayerCameraManager.h"
#include "Cesium3DTileset.h"
#include "CesiumCartographicPolygon.h"
#include "CesiumGeoreference.h"
#include "CesiumPolygonRasterOverlay.h"
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Components/SpotLightComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "ProceduralMeshComponent.h"

namespace
{
	constexpr float M = 100.f;
	constexpr double ResampleM = 10.0;     // pas d'échantillonnage des hauteurs le long des voies
	constexpr double RoadLiftM = 0.15;     // SPEC §4b : chaussée à +0,15 m au-dessus des tuiles
	constexpr double CurbM = 0.15;
	constexpr double SidewalkWidthM = 2.0;

	enum ERoadSlot { SlotAsphalt = 0, SlotSidewalk = 1, SlotCurb = 2 };

	FIntPoint GridKey(const FVector2D& LonLat)
	{
		const FVector2D L = SingaporeData::ToLocal(LonLat);
		return FIntPoint(FMath::FloorToInt(L.X), FMath::FloorToInt(L.Y));
	}

	double ClassLift(ESingaporeRoadClass Class)
	{
		// Les grandes voies passent au-dessus des petites aux carrefours (évite le scintillement).
		switch (Class)
		{
		case ESingaporeRoadClass::Motorway:
		case ESingaporeRoadClass::Trunk: return 0.05;
		case ESingaporeRoadClass::Primary: return 0.04;
		case ESingaporeRoadClass::Secondary: return 0.03;
		case ESingaporeRoadClass::Tertiary: return 0.02;
		case ESingaporeRoadClass::Link: return 0.025;
		default: return 0.0;
		}
	}

	double LampSpacingM(ESingaporeRoadClass Class)
	{
		switch (Class)
		{
		case ESingaporeRoadClass::Motorway: return 45.0;
		case ESingaporeRoadClass::Trunk:
		case ESingaporeRoadClass::Primary: return 32.0;
		case ESingaporeRoadClass::Secondary:
		case ESingaporeRoadClass::Tertiary: return 30.0;
		case ESingaporeRoadClass::Residential: return 35.0;
		default: return 0.0;
		}
	}

	uint32 Hash32(uint64 V)
	{
		V ^= V >> 33; V *= 0xff51afd7ed558ccdULL; V ^= V >> 33; V *= 0xc4ceb3fe1a85ec53ULL; V ^= V >> 33;
		return static_cast<uint32>(V);
	}
}

void FSingaporeLaneChunk::Sample(double S, FVector& OutPosition, FVector& OutDirection) const
{
	if (Points.Num() < 2)
	{
		OutPosition = Points.Num() ? Points[0] : FVector::ZeroVector;
		OutDirection = FVector::ForwardVector;
		return;
	}
	S = FMath::Clamp(S, 0.0, Length());
	int32 i = Algo::UpperBound(Distance, S) - 1;
	i = FMath::Clamp(i, 0, Points.Num() - 2);
	const double SegLen = FMath::Max(Distance[i + 1] - Distance[i], 1e-3);
	const double T = (S - Distance[i]) / SegLen;
	OutPosition = FMath::Lerp(Points[i], Points[i + 1], T);
	OutDirection = (Points[i + 1] - Points[i]).GetSafeNormal();
}

ASingaporeStreetLayer::ASingaporeStreetLayer()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

ASingaporeStreetLayer* ASingaporeStreetLayer::Find(const UObject* WorldContext)
{
	if (const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr)
	{
		for (TActorIterator<ASingaporeStreetLayer> It(World); It; ++It)
		{
			return *It;
		}
	}
	return nullptr;
}

void ASingaporeStreetLayer::BeginPlay()
{
	Super::BeginPlay();
	if (!SingaporeData::IsAvailable())
	{
		UE_LOG(LogSingapore, Warning, TEXT("Couche rue désactivée : data/ introuvable"));
		SetActorTickEnabled(false);
		return;
	}
	FSingaporeAssets::Get().Initialize(this);
	bLoadingWorld = true;
	WorldDataFuture = Async(EAsyncExecution::Thread, [] { return FSingaporeWorldData::Load(); });

	if (ACesium3DTileset* Tiles = Tileset())
	{
		ClipOverlay = NewObject<UCesiumPolygonRasterOverlay>(Tiles, TEXT("StreetClipping"));
		ClipOverlay->ExcludeSelectedTiles = false;
		ClipOverlay->bAutoActivate = false;
		ClipOverlay->RegisterComponent();
	}
}

void ASingaporeStreetLayer::EndPlay(const EEndPlayReason::Type Reason)
{
	for (TPair<FIntPoint, TFuture<TSharedPtr<FSingaporeCell>>>& Pending : PendingCells)
	{
		Pending.Value.Wait();
	}
	if (bLoadingWorld)
	{
		WorldDataFuture.Wait();
	}
	Super::EndPlay(Reason);
}

ACesiumGeoreference* ASingaporeStreetLayer::Georeference() const
{
	return ACesiumGeoreference::GetDefaultGeoreference(this);
}

ACesium3DTileset* ASingaporeStreetLayer::Tileset() const
{
	for (TActorIterator<ACesium3DTileset> It(GetWorld()); It; ++It)
	{
		return *It;
	}
	return nullptr;
}

FVector ASingaporeStreetLayer::ToUnreal(const FVector2D& LonLat, double HeightM) const
{
	const ACesiumGeoreference* Geo = Georeference();
	return Geo ? Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(LonLat.X, LonLat.Y, HeightM)) : FVector::ZeroVector;
}

bool ASingaporeStreetLayer::TraceGroundHeight(const FVector2D& LonLat, bool bFromAbove, double& OutHeightM) const
{
	const FIntPoint Key = GridKey(LonLat);
	TMap<FIntPoint, float>& Cache = bFromAbove ? DeckCache : GroundCache;
	if (const float* Cached = Cache.Find(Key))
	{
		OutHeightM = *Cached;
		return true;
	}
	const ACesiumGeoreference* Geo = Georeference();
	if (!Geo)
	{
		return false;
	}
	// Au sol : rayon tiré depuis le dessous (collisions double face) pour ignorer viaducs et
	// auvents ; ponts : depuis le dessus pour trouver le tablier.
	const FVector Low = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(LonLat.X, LonLat.Y, -80.0));
	const FVector High = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(LonLat.X, LonLat.Y, bFromAbove ? 150.0 : 400.0));
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(SingaporeStreetTrace), true);
	Params.AddIgnoredActor(this);
	const bool bHit = bFromAbove
		? GetWorld()->LineTraceSingleByChannel(Hit, High, Low, ECC_Visibility, Params)
		: GetWorld()->LineTraceSingleByChannel(Hit, Low, High, ECC_Visibility, Params);
	if (!bHit)
	{
		return false;
	}
	OutHeightM = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Hit.ImpactPoint).Z;
	Cache.Add(Key, static_cast<float>(OutHeightM));
	return true;
}

UHierarchicalInstancedStaticMeshComponent* ASingaporeStreetLayer::MakeInstances(UStaticMesh* Mesh, bool bShadows, int32 CustomFloats)
{
	UHierarchicalInstancedStaticMeshComponent* Component = NewObject<UHierarchicalInstancedStaticMeshComponent>(this);
	Component->SetStaticMesh(Mesh);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->SetCastShadow(bShadows);
	Component->SetNumCustomDataFloats(CustomFloats);
	Component->SetupAttachment(RootComponent);
	Component->RegisterComponent();
	return Component;
}

// ---------------------------------------------------------------------------
// Boucle principale
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	if (bLoadingWorld)
	{
		if (!WorldDataFuture.IsReady())
		{
			return;
		}
		WorldData = WorldDataFuture.Get();
		bLoadingWorld = false;
		if (!WorldData)
		{
			SetActorTickEnabled(false);
			return;
		}
	}

	UpdateCamera();
	StreamCells();

	WaterTimer -= DeltaSeconds;
	if (WaterTimer <= 0.0)
	{
		WaterTimer = 1.0;
		UpdateWater();
	}

	UpdateLights();

	ClipRefreshTimer -= DeltaSeconds;
	if (bClipDirty && ClipRefreshTimer <= 0.0)
	{
		RefreshClipping();
	}
}

void ASingaporeStreetLayer::UpdateCamera()
{
	if (const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(this, 0))
	{
		CameraLocation = Camera->GetCameraLocation();
		if (const ACesiumGeoreference* Geo = Georeference())
		{
			const FVector Llh = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(CameraLocation);
			CameraLonLat = FVector2D(Llh.X, Llh.Y);
		}
	}
}

void ASingaporeStreetLayer::StreamCells()
{
	const FVector2D CamLocal = SingaporeData::ToLocal(CameraLonLat);
	const int32 Reach = FMath::CeilToInt(RadiusM / SingaporeData::CellSizeM) + 1;
	const FIntPoint Center = SingaporeData::CellOf(CameraLonLat);

	auto CellDistance = [&](const FIntPoint& Key)
	{
		const FVector2D CellCenter((Key.X + 0.5) * SingaporeData::CellSizeM, (Key.Y + 0.5) * SingaporeData::CellSizeM);
		return FVector2D::Distance(CellCenter, CamLocal);
	};

	// Décharger ce qui est loin (avec hystérésis).
	TArray<FIntPoint> ToRemove;
	for (TPair<FIntPoint, FBuiltCell>& Pair : Cells)
	{
		if (CellDistance(Pair.Key) > RadiusM + 250.0)
		{
			ToRemove.Add(Pair.Key);
		}
	}
	for (const FIntPoint& Key : ToRemove)
	{
		DestroyCell(Cells[Key]);
		Cells.Remove(Key);
	}

	// Terminer les chargements prêts : une seule construction par image pour lisser le coût.
	ACesium3DTileset* Tiles = Tileset();
	const bool bTilesReady = !Tiles || Tiles->GetLoadProgress() >= 95.0f;
	bool bBuilt = false;
	for (auto It = PendingCells.CreateIterator(); It; ++It)
	{
		if (!It->Value.IsReady())
		{
			continue;
		}
		if (bBuilt || !bTilesReady)
		{
			break;
		}
		const TSharedPtr<FSingaporeCell> Loaded = It->Value.Get();
		const FIntPoint Key = It->Key;
		It.RemoveCurrent();
		if (Loaded && CellDistance(Key) <= RadiusM + 250.0)
		{
			BuildCell(*Loaded);
			bBuilt = true;
		}
	}

	// Demander les cellules manquantes, les plus proches d'abord (2 lectures en parallèle au plus).
	TArray<TPair<double, FIntPoint>> Wanted;
	for (int32 dx = -Reach; dx <= Reach; ++dx)
	{
		for (int32 dy = -Reach; dy <= Reach; ++dy)
		{
			const FIntPoint Key(Center.X + dx, Center.Y + dy);
			const double D = CellDistance(Key);
			if (D <= RadiusM && WorldData->CellKeys.Contains(Key) && !Cells.Contains(Key) && !PendingCells.Contains(Key))
			{
				Wanted.Add({D, Key});
			}
		}
	}
	Wanted.Sort([](const auto& A, const auto& B) { return A.Key < B.Key; });
	bWantsMoreCells = Wanted.Num() > 0;
	for (const auto& W : Wanted)
	{
		if (PendingCells.Num() >= 2)
		{
			break;
		}
		const FIntPoint Key = W.Value;
		PendingCells.Add(Key, Async(EAsyncExecution::ThreadPool, [Key] { return FSingaporeWorldData::LoadCell(Key); }));
	}
}

void ASingaporeStreetLayer::BuildCell(const FSingaporeCell& Cell)
{
	FBuiltCell& Built = Cells.Add(Cell.Key);
	Built.Key = Cell.Key;
	const FVector2D CenterLonLat = SingaporeData::ToLonLat(FVector2D((Cell.Key.X + 0.5) * SingaporeData::CellSizeM, (Cell.Key.Y + 0.5) * SingaporeData::CellSizeM));
	Built.Center = ToUnreal(CenterLonLat, 10.0);

	BuildRoads(Cell, Built);
	BuildTrees(Cell, Built);
	BuildNodes(Cell, Built);
	BuildClipping(Cell, Built);
}

void ASingaporeStreetLayer::DestroyCell(FBuiltCell& Cell)
{
	for (UActorComponent* Component : Cell.Components)
	{
		if (Component) Component->DestroyComponent();
	}
	for (USpotLightComponent* Light : Cell.LampLights)
	{
		if (Light) Light->DestroyComponent();
	}
	for (ACesiumCartographicPolygon* Polygon : Cell.ClipPolygons)
	{
		if (Polygon) Polygon->Destroy();
	}
	if (Cell.ClipPolygons.Num() > 0)
	{
		bClipDirty = true;
	}
	const int32 Before = LaneChunks.Num();
	LaneChunks.RemoveAll([&](const TSharedPtr<FSingaporeLaneChunk>& Chunk) { return Chunk->Cell == Cell.Key; });
	if (LaneChunks.Num() != Before)
	{
		++LaneChunksVersion;
	}
}

// ---------------------------------------------------------------------------
// Routes, trottoirs, bordures
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::BuildRoads(const FSingaporeCell& Cell, FBuiltCell& Built)
{
	const ACesiumGeoreference* Geo = Georeference();
	if (!Geo)
	{
		return;
	}
	FSingaporeMeshData Mesh;
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	UHierarchicalInstancedStaticMeshComponent* Lamps = MakeInstances(Assets.StreetLamp, true);
	Built.Components.Add(Lamps);

	const FMatrix EnuFrame = [&]
	{
		FMatrix F = Geo->ComputeEastSouthUpToUnrealTransformation(Built.Center);
		F.RemoveScaling();
		F.SetOrigin(FVector::ZeroVector);
		return F;
	}();
	const FVector Up = EnuFrame.TransformVector(FVector::UpVector).GetSafeNormal();

	for (const int64 Id : Cell.RoadIds)
	{
		const FSingaporeRoad* Road = WorldData->Roads.Find(Id);
		if (!Road || Road->bTunnel)
		{
			continue;
		}
		// Les sentiers piétons cartographiés à part (trottoirs OSM) restent ceux des tuiles,
		// sauf les rues piétonnes.
		if (Road->Class == ESingaporeRoadClass::Foot && Road->Highway != TEXT("pedestrian"))
		{
			continue;
		}

		// Polyligne rééchantillonnée en mètres locaux.
		TArray<FVector2D> Local;
		for (int32 i = 0; i < Road->Points.Num(); ++i)
		{
			const FVector2D P = SingaporeData::ToLocal(Road->Points[i]);
			if (i > 0)
			{
				const FVector2D Prev = Local.Last();
				const double Len = FVector2D::Distance(Prev, P);
				const int32 Steps = FMath::FloorToInt(Len / ResampleM);
				for (int32 s = 1; s < Steps; ++s)
				{
					Local.Add(FMath::Lerp(Prev, P, double(s) / Steps));
				}
			}
			if (Local.Num() == 0 || FVector2D::Distance(Local.Last(), P) > 0.3)
			{
				Local.Add(P);
			}
		}
		const int32 N = Local.Num();
		if (N < 2)
		{
			continue;
		}

		// Segments dont le milieu est dans cette cellule : chaque segment n'est construit qu'une fois.
		TArray<bool> InCell;
		InCell.SetNumZeroed(N - 1);
		bool bAny = false;
		for (int32 i = 0; i < N - 1; ++i)
		{
			const FVector2D Mid = (Local[i] + Local[i + 1]) * 0.5;
			InCell[i] = FMath::FloorToInt(Mid.X / SingaporeData::CellSizeM) == Cell.Key.X && FMath::FloorToInt(Mid.Y / SingaporeData::CellSizeM) == Cell.Key.Y;
			bAny |= InCell[i];
		}
		if (!bAny)
		{
			continue;
		}

		// Hauteurs (seulement pour les sommets utiles).
		const bool bDeck = Road->bBridge || Road->Layer > 0;
		TArray<double> Height;
		TArray<bool> HasHeight;
		Height.SetNumZeroed(N);
		HasHeight.SetNumZeroed(N);
		for (int32 i = 0; i < N; ++i)
		{
			const bool bNeeded = (i < N - 1 && InCell[i]) || (i > 0 && InCell[i - 1]);
			if (bNeeded)
			{
				HasHeight[i] = TraceGroundHeight(SingaporeData::ToLonLat(Local[i]), bDeck, Height[i]);
			}
		}
		// Combler les trous de traçage par interpolation des voisins.
		for (int32 i = 0; i < N; ++i)
		{
			if (HasHeight[i]) continue;
			int32 a = i - 1, b = i + 1;
			while (a >= 0 && !HasHeight[a]) --a;
			while (b < N && !HasHeight[b]) ++b;
			if (a >= 0 && b < N) Height[i] = FMath::Lerp(Height[a], Height[b], double(i - a) / (b - a));
			else if (a >= 0) Height[i] = Height[a];
			else if (b < N) Height[i] = Height[b];
			else Height[i] = 10.0;
		}

		const double HalfW = Road->WidthM * 0.5;
		const double Lift = RoadLiftM + ClassLift(Road->Class);
		const bool bPedestrianStreet = Road->Class == ESingaporeRoadClass::Foot;
		const int32 RoadSlot = bPedestrianStreet ? SlotSidewalk : SlotAsphalt;

		// Normales gauche (mitrées) en mètres locaux.
		TArray<FVector2D> Left;
		Left.SetNum(N);
		for (int32 i = 0; i < N; ++i)
		{
			const FVector2D DirA = (Local[FMath::Min(i + 1, N - 1)] - Local[FMath::Max(i - 1, 0)]).GetSafeNormal();
			FVector2D L(-DirA.Y, DirA.X);
			if (i > 0 && i < N - 1)
			{
				const FVector2D Seg = (Local[i + 1] - Local[i]).GetSafeNormal();
				const double CosHalf = FMath::Max(FVector2D::DotProduct(L, FVector2D(-Seg.Y, Seg.X)), 0.5);
				L /= CosHalf;
			}
			Left[i] = L;
		}

		// Prolongement aux extrémités (comme les corridors de clipping du pipeline).
		auto Extended = [&](int32 i) -> FVector2D
		{
			if (i == 0) return Local[0] - (Local[1] - Local[0]).GetSafeNormal() * HalfW;
			if (i == N - 1) return Local[N - 1] + (Local[N - 1] - Local[N - 2]).GetSafeNormal() * HalfW;
			return Local[i];
		};

		auto ToWorld = [&](const FVector2D& LocalPoint, double H) -> FVector3f
		{
			return FVector3f(Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(SingaporeData::ToLonLat(LocalPoint).X, SingaporeData::ToLonLat(LocalPoint).Y, H)) - GetActorLocation());
		};

		const FVector3f Nrm = FVector3f(Up);
		double Along = 0.0;
		TSharedPtr<FSingaporeLaneChunk> Chunk;
		double LampCursor = Hash32(Id) % 20;
		const double LampSpacing = LampSpacingM(Road->Class);

		for (int32 i = 0; i < N - 1; ++i)
		{
			const double SegLen = FVector2D::Distance(Local[i], Local[i + 1]);
			if (!InCell[i])
			{
				Along += SegLen;
				LampCursor += SegLen;
				Chunk.Reset();
				continue;
			}
			const FVector2D A = Extended(i), B = Extended(i + 1);
			const double HA = Height[i] + Lift, HB = Height[i + 1] + Lift;
			const FVector2D LA = Left[i] * HalfW, LB = Left[i + 1] * HalfW;
			const float UvLanes = static_cast<float>(Road->Oneway != 0 ? -Road->Lanes : Road->Lanes);
			const FVector2f Info(UvLanes, Road->WidthM);
			const float V0 = static_cast<float>(Along), V1 = static_cast<float>(Along + SegLen);

			// Chaussée (u = 0 à gauche, 1 à droite ; v = distance en m).
			const int32 a = Mesh.AddVertex(ToWorld(A + LA, HA), Nrm, FVector2f(0.f, V0), Info);
			const int32 b = Mesh.AddVertex(ToWorld(A - LA, HA), Nrm, FVector2f(1.f, V0), Info);
			const int32 c = Mesh.AddVertex(ToWorld(B - LB, HB), Nrm, FVector2f(1.f, V1), Info);
			const int32 d = Mesh.AddVertex(ToWorld(B + LB, HB), Nrm, FVector2f(0.f, V1), Info);
			Mesh.AddQuad(RoadSlot, a, d, c, b);

			// Trottoirs surélevés et bordures.
			if (Road->Sidewalks > 0 && !bPedestrianStreet)
			{
				for (int32 Side = -1; Side <= 1; Side += 2)
				{
					if (Road->Sidewalks == 1 && Side == 1) continue; // un seul trottoir : à gauche (côté trottoir à Singapour)
					const FVector2D InA = A + Left[i] * (HalfW * -Side), InB = B + Left[i + 1] * (HalfW * -Side);
					const FVector2D OutA = A + Left[i] * ((HalfW + SidewalkWidthM) * -Side), OutB = B + Left[i + 1] * ((HalfW + SidewalkWidthM) * -Side);
					const double TopA = HA + CurbM, TopB = HB + CurbM;
					const int32 s0 = Mesh.AddVertex(ToWorld(InA, TopA), Nrm, FVector2f(0.f, V0));
					const int32 s1 = Mesh.AddVertex(ToWorld(OutA, TopA), Nrm, FVector2f(SidewalkWidthM, V0));
					const int32 s2 = Mesh.AddVertex(ToWorld(OutB, TopB), Nrm, FVector2f(SidewalkWidthM, V1));
					const int32 s3 = Mesh.AddVertex(ToWorld(InB, TopB), Nrm, FVector2f(0.f, V1));
					if (Side < 0) Mesh.AddQuad(SlotSidewalk, s0, s1, s2, s3); else Mesh.AddQuad(SlotSidewalk, s0, s3, s2, s1);

					// Face verticale de la bordure, tournée vers la chaussée.
					const FVector2D SideN = (Left[i] * Side).GetSafeNormal();
					const FVector3f CurbN = FVector3f(FVector(EnuFrame.TransformVector(FVector(SideN.X, -SideN.Y, 0.0))).GetSafeNormal());
					const int32 k0 = Mesh.AddVertex(ToWorld(InA, HA), CurbN, FVector2f(0.f, V0));
					const int32 k1 = Mesh.AddVertex(ToWorld(InA, TopA), CurbN, FVector2f(1.f, V0));
					const int32 k2 = Mesh.AddVertex(ToWorld(InB, TopB), CurbN, FVector2f(1.f, V1));
					const int32 k3 = Mesh.AddVertex(ToWorld(InB, HB), CurbN, FVector2f(0.f, V1));
					if (Side < 0) Mesh.AddQuad(SlotCurb, k0, k1, k2, k3); else Mesh.AddQuad(SlotCurb, k0, k3, k2, k1);
				}
			}

			// Lampadaires régulièrement espacés, sur le trottoir, tournés vers la chaussée.
			if (LampSpacing > 0.0 && !bDeck)
			{
				LampCursor += SegLen;
				while (LampCursor >= LampSpacing)
				{
					LampCursor -= LampSpacing;
					const double T = FMath::Clamp(1.0 - LampCursor / FMath::Max(SegLen, 0.01), 0.0, 1.0);
					const FVector2D P = FMath::Lerp(Local[i], Local[i + 1], T);
					const int32 Side = (Road->Lanes >= 4 || (Hash32(Id + i) & 1)) ? ((Hash32(Id * 3 + i) & 1) ? 1 : -1) : -1;
					const FVector2D Normal = Left[i].GetSafeNormal() * Side;
					const FVector2D Foot = P + Normal * (HalfW + (Road->Sidewalks ? 0.6 : 0.8));
					const double H = FMath::Lerp(Height[i], Height[i + 1], T) + Lift + CurbM;
					const FVector World = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(SingaporeData::ToLonLat(Foot).X, SingaporeData::ToLonLat(Foot).Y, H));
					const FVector Toward = EnuFrame.TransformVector(FVector(-Normal.X, Normal.Y, 0.0)).GetSafeNormal();
					const FRotator Rot = FRotationMatrix::MakeFromXZ(Toward, Up).Rotator();
					Lamps->AddInstance(FTransform(Rot, World), true);

					// Lumière réelle (MegaLights) sous la tête du lampadaire.
					USpotLightComponent* Light = NewObject<USpotLightComponent>(this);
					Light->SetupAttachment(RootComponent);
					Light->SetMobility(EComponentMobility::Movable);
					Light->SetWorldLocationAndRotation(World + Toward * 190.0 + Up * 905.0, FRotationMatrix::MakeFromX(-Up).Rotator());
					Light->SetIntensityUnits(ELightUnits::Candelas);
					Light->SetIntensity(0.f);
					Light->SetLightColor(FLinearColor(1.0f, 0.88f, 0.72f));
					Light->SetAttenuationRadius(3200.f);
					Light->SetOuterConeAngle(68.f);
					Light->SetInnerConeAngle(40.f);
					Light->SetCastShadows(true);        // ombres en lancer de rayons (MegaLights), pas de VSM
					Light->SetVolumetricScatteringIntensity(0.f); // sinon le brouillard volumétrique noie la ville
					Light->SetVisibility(false);
					Light->RegisterComponent();
					Built.LampLights.Add(Light);
				}
			}

			// Tronçons pour le trafic.
			if (Road->IsDrivable() && Road->Class != ESingaporeRoadClass::Service)
			{
				if (!Chunk)
				{
					Chunk = MakeShared<FSingaporeLaneChunk>();
					Chunk->RoadId = Id;
					Chunk->Cell = Cell.Key;
					Chunk->Lanes = Road->Lanes;
					Chunk->Oneway = Road->Oneway;
					Chunk->WidthM = Road->WidthM;
					Chunk->Class = Road->Class;
					Chunk->Up = Up;
					const FVector P0 = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(SingaporeData::ToLonLat(Local[i]).X, SingaporeData::ToLonLat(Local[i]).Y, HA));
					Chunk->Points.Add(P0);
					Chunk->Distance.Add(0.0);
					LaneChunks.Add(Chunk);
					++LaneChunksVersion;
				}
				const FVector P1 = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(SingaporeData::ToLonLat(Local[i + 1]).X, SingaporeData::ToLonLat(Local[i + 1]).Y, HB));
				Chunk->Distance.Add(Chunk->Distance.Last() + FVector::Distance(Chunk->Points.Last(), P1));
				Chunk->Points.Add(P1);
			}
			Along += SegLen;
		}
	}

	if (Mesh.Positions.Num() > 0)
	{
		UProceduralMeshComponent* Component = NewObject<UProceduralMeshComponent>(this);
		Component->SetupAttachment(RootComponent);
		Component->SetMobility(EComponentMobility::Movable);
		Component->bUseAsyncCooking = true;
		Component->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
		Component->SetCollisionResponseToChannel(ECC_Visibility, ECR_Ignore); // les traçages de hauteur visent les tuiles
		Component->SetCustomDepthStencilValue(1);
		Component->SetRenderCustomDepth(true); // pas de fenêtres procédurales sur nos objets
		Component->RegisterComponent();
		Mesh.ApplyTo(Component, {Assets.Asphalt, Assets.Sidewalk, Assets.Curb}, true);
		Built.Components.Add(Component);
	}
}

// ---------------------------------------------------------------------------
// Arbres, mobilier
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::BuildTrees(const FSingaporeCell& Cell, FBuiltCell& Built)
{
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	UHierarchicalInstancedStaticMeshComponent* Kinds[static_cast<int32>(ESingaporeTreeKind::Count)] = {};
	UHierarchicalInstancedStaticMeshComponent* Patches = nullptr;
	const ACesiumGeoreference* Geo = Georeference();
	if (!Geo || Cell.Trees.Num() == 0)
	{
		return;
	}
	FMatrix Frame = Geo->ComputeEastSouthUpToUnrealTransformation(Built.Center);
	Frame.RemoveScaling();
	const FVector Up = Frame.TransformVector(FVector::UpVector).GetSafeNormal();
	const FVector East = Frame.TransformVector(FVector::ForwardVector).GetSafeNormal();

	for (const FSingaporeTree& Tree : Cell.Trees)
	{
		double Ground = 0.0;
		if (!TraceGroundHeight(Tree.LonLat, false, Ground))
		{
			continue;
		}

		// Arbre à ciel ouvert ? Au centre et sur le pourtour de la découpe, la surface vue d'en haut
		// ne doit pas dépasser la couronne : sinon c'est un toit, un auvent ou une façade, qu'on ne
		// découpe pas (et l'arbre, caché ou sur un toit-jardin, n'est pas posé).
		const double ClipR = Tree.CrownRadiusM * 0.85;
		const double MaxTop = Ground + Tree.HeightM * 1.6 + 5.0;
		const FVector2D C = SingaporeData::ToLocal(Tree.LonLat);
		bool bOpenSky = true;
		for (int32 q = 0; q < 5 && bOpenSky; ++q)
		{
			const FVector2D Offset = q == 0 ? FVector2D::ZeroVector : FVector2D(FMath::Cos(q * HALF_PI), FMath::Sin(q * HALF_PI)) * ClipR;
			double Top = 0.0;
			if (TraceGroundHeight(SingaporeData::ToLonLat(C + Offset), true, Top) && Top > MaxTop)
			{
				bOpenSky = false;
			}
		}
		if (!bOpenSky)
		{
			continue;
		}

		const int32 K = static_cast<int32>(Tree.Kind);
		if (!Kinds[K])
		{
			Kinds[K] = MakeInstances(Assets.Tree(Tree.Kind), true, 1);
			Built.Components.Add(Kinds[K]);
		}
		const FVector2f Model = FSingaporeAssets::TreeModelSize(Tree.Kind);
		const float ScaleZ = FMath::Clamp(Tree.HeightM / Model.X, 0.25f, 3.0f);
		const float ScaleXY = FMath::Clamp(Tree.CrownRadiusM / Model.Y, ScaleZ * 0.6f, ScaleZ * 1.3f); // au-delà, le tronc devient énorme
		const uint32 Seed = Hash32(static_cast<uint64>(Tree.LonLat.X * 1e7) ^ (static_cast<uint64>(Tree.LonLat.Y * 1e7) << 20));
		const FQuat Yaw(Up, (Seed % 360) * PI / 180.0);
		const FQuat Base = FRotationMatrix::MakeFromXZ(East, Up).ToQuat();
		const FVector Pos = ToUnreal(Tree.LonLat, Ground - 0.1);
		const int32 Index = Kinds[K]->AddInstance(FTransform(Yaw * Base, Pos, FVector(ScaleXY, ScaleXY, ScaleZ)), true);
		Kinds[K]->SetCustomDataValue(Index, 0, (Seed & 0xFF) / 255.f, false);

		// Sol sous la couronne découpée (plus large que la découpe).
		if (!Patches)
		{
			Patches = MakeInstances(Assets.GroundPatch, false);
			Built.Components.Add(Patches);
		}
		const float R = Tree.CrownRadiusM * 0.95f;
		Patches->AddInstance(FTransform(Base, ToUnreal(Tree.LonLat, Ground + 0.04), FVector(R, R, 1.f)), true);

		FSingaporeRing Ring;
		for (int32 k = 0; k <= 8; ++k)
		{
			const double A = (k % 8) * PI / 4.0 + PI / 8.0;
			Ring.Add(SingaporeData::ToLonLat(C + FVector2D(FMath::Cos(A), FMath::Sin(A)) * ClipR));
		}
		if (ACesiumCartographicPolygon* P = SpawnClipPolygon(Ring)) Built.ClipPolygons.Add(P);
	}
	for (UHierarchicalInstancedStaticMeshComponent* Component : Kinds)
	{
		if (Component) Component->MarkRenderStateDirty();
	}
}

void ASingaporeStreetLayer::BuildNodes(const FSingaporeCell& Cell, FBuiltCell& Built)
{
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	const ACesiumGeoreference* Geo = Georeference();
	if (!Geo)
	{
		return;
	}
	FMatrix Frame = Geo->ComputeEastSouthUpToUnrealTransformation(Built.Center);
	Frame.RemoveScaling();
	const FVector Up = Frame.TransformVector(FVector::UpVector).GetSafeNormal();
	UHierarchicalInstancedStaticMeshComponent* Signals = nullptr;

	for (const FSingaporeNode& Node : Cell.Nodes)
	{
		if (Node.Kind != TEXT('s'))
		{
			continue;
		}
		if (!Signals)
		{
			Signals = MakeInstances(Assets.TrafficLight, true);
			Built.Components.Add(Signals);
		}
		// Quatre poteaux aux coins du carrefour.
		const FVector2D C = SingaporeData::ToLocal(Node.LonLat);
		for (int32 q = 0; q < 4; ++q)
		{
			const double A = PI * 0.25 + q * PI * 0.5;
			const FVector2D P = C + FVector2D(FMath::Cos(A), FMath::Sin(A)) * 9.0;
			double Ground = 0.0;
			if (!TraceGroundHeight(SingaporeData::ToLonLat(P), false, Ground))
			{
				continue;
			}
			const FVector Toward = Frame.TransformVector(FVector(-FMath::Cos(A), FMath::Sin(A), 0.0)).GetSafeNormal();
			Signals->AddInstance(FTransform(FRotationMatrix::MakeFromXZ(Toward, Up).Rotator(), ToUnreal(SingaporeData::ToLonLat(P), Ground + RoadLiftM + CurbM)), true);
		}
	}
}

// ---------------------------------------------------------------------------
// Clipping (SPEC §4f)
// ---------------------------------------------------------------------------

ACesiumCartographicPolygon* ASingaporeStreetLayer::SpawnClipPolygon(const FSingaporeRing& Ring)
{
	if (Ring.Num() < 4)
	{
		return nullptr;
	}
	ACesiumCartographicPolygon* Polygon = GetWorld()->SpawnActor<ACesiumCartographicPolygon>();
	if (!Polygon)
	{
		return nullptr;
	}
	TArray<FVector> Points;
	Points.Reserve(Ring.Num());
	for (int32 i = 0; i < Ring.Num() - 1; ++i) // anneau fermé : le dernier point répète le premier
	{
		Points.Add(FVector(Ring[i].X, Ring[i].Y, 0.0));
	}
	Polygon->SetPolygonPoints(ECesiumCoordinateReferenceSystem::LongitudeLatitudeHeight, Points);
	return Polygon;
}

void ASingaporeStreetLayer::BuildClipping(const FSingaporeCell& Cell, FBuiltCell& Built)
{
	for (const FSingaporeRing& Ring : Cell.ClipRoads)
	{
		if (ACesiumCartographicPolygon* P = SpawnClipPolygon(Ring)) Built.ClipPolygons.Add(P);
	}
	// Les découpes d'arbres sont faites arbre par arbre dans BuildTrees (contrôle « ciel ouvert »).
	bClipDirty = true;
}

void ASingaporeStreetLayer::SetClippingEnabled(bool bEnabled)
{
	bClippingEnabled = bEnabled;
	bClipDirty = true;
	ClipRefreshTimer = 0.0;
}

void ASingaporeStreetLayer::RefreshClipping()
{
	bClipDirty = false;
	ClipRefreshTimer = 3.0; // le rafraîchissement recharge les textures de découpe : pas trop souvent
	if (!ClipOverlay)
	{
		return;
	}
	ClipOverlay->Polygons.Reset();
	if (bClippingEnabled)
	{
		for (const TPair<FIntPoint, FBuiltCell>& Pair : Cells)
		{
			for (ACesiumCartographicPolygon* Polygon : Pair.Value.ClipPolygons)
			{
				ClipOverlay->Polygons.Add(Polygon);
			}
		}
		for (const TPair<int32, FBuiltWater>& Pair : BuiltWater)
		{
			for (ACesiumCartographicPolygon* Polygon : Pair.Value.ClipPolygons)
			{
				ClipOverlay->Polygons.Add(Polygon);
			}
		}
	}
	if (ClipOverlay->Polygons.Num() == 0)
	{
		ClipOverlay->Deactivate();
		return;
	}
	if (ClipOverlay->IsActive())
	{
		ClipOverlay->Refresh();
	}
	else
	{
		ClipOverlay->Activate(true);
	}
}

// ---------------------------------------------------------------------------
// Eau (jalon 6)
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::UpdateWater()
{
	ACesium3DTileset* Tiles = Tileset();
	if (Tiles && Tiles->GetLoadProgress() < 95.0f)
	{
		return;
	}
	const FVector2D Cam = SingaporeData::ToLocal(CameraLonLat);
	int32 BuiltThisTick = 0;
	for (int32 i = 0; i < WorldData->Water.Num() && BuiltThisTick < 2; ++i)
	{
		if (BuiltWater.Contains(i) || FailedWater.Contains(i))
		{
			continue;
		}
		const FSingaporeWater& W = WorldData->Water[i];
		double Nearest = TNumericLimits<double>::Max();
		for (int32 v = 0; v < W.Vertices.Num(); v += FMath::Max(1, W.Vertices.Num() / 64))
		{
			Nearest = FMath::Min(Nearest, FVector2D::Distance(SingaporeData::ToLocal(W.Vertices[v]), Cam));
		}
		if (Nearest > WaterRadiusM)
		{
			continue;
		}
		if (BuildWater(i))
		{
			++BuiltThisTick;
		}
	}
}

bool ASingaporeStreetLayer::BuildWater(int32 Index)
{
	const FSingaporeWater& W = WorldData->Water[Index];
	const ACesiumGeoreference* Geo = Georeference();
	if (!Geo)
	{
		return false;
	}

	// Hauteur de la surface : médiane de quelques centres de triangles tracés depuis le dessus.
	TArray<double> Samples;
	const int32 Tris = W.Triangles.Num() / 3;
	for (int32 t = 0; t < Tris && Samples.Num() < 9; t += FMath::Max(1, Tris / 9))
	{
		const FVector2D C = (W.Vertices[W.Triangles[t * 3]] + W.Vertices[W.Triangles[t * 3 + 1]] + W.Vertices[W.Triangles[t * 3 + 2]]) / 3.0;
		double H;
		if (TraceGroundHeight(C, true, H))
		{
			Samples.Add(H);
		}
	}
	if (Samples.Num() < 1)
	{
		return false; // tuiles pas prêtes : on réessaiera
	}
	Samples.Sort();
	const double Surface = Samples[Samples.Num() / 2] + 0.05;

	FSingaporeMeshData Mesh;
	FMatrix Frame = Geo->ComputeEastSouthUpToUnrealTransformation(ToUnreal(W.Vertices[0], Surface));
	Frame.RemoveScaling();
	const FVector3f Up(FVector(Frame.TransformVector(FVector::UpVector)).GetSafeNormal());
	for (const FVector2D& V : W.Vertices)
	{
		const FVector2D L = SingaporeData::ToLocal(V);
		Mesh.AddVertex(FVector3f(ToUnreal(V, Surface) - GetActorLocation()), Up, FVector2f(L.X, L.Y));
	}
	for (int32 t = 0; t + 2 < W.Triangles.Num(); t += 3)
	{
		// Orientation choisie triangle par triangle : face visible vers le haut (voir AddTriangle).
		const int32 A = W.Triangles[t], B = W.Triangles[t + 1], C = W.Triangles[t + 2];
		const FVector3f Cross = FVector3f::CrossProduct(Mesh.Positions[B] - Mesh.Positions[A], Mesh.Positions[C] - Mesh.Positions[A]);
		if (FVector3f::DotProduct(Cross, Up) >= 0.f) Mesh.AddTriangle(0, A, B, C); else Mesh.AddTriangle(0, A, C, B);
	}

	UProceduralMeshComponent* Component = NewObject<UProceduralMeshComponent>(this);
	Component->SetupAttachment(RootComponent);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->SetCastShadow(false);
	Component->SetCustomDepthStencilValue(2); // 2 = eau : reflet de la ville la nuit (post-process)
	Component->SetRenderCustomDepth(true);
	Component->RegisterComponent();
	Mesh.ApplyTo(Component, {FSingaporeAssets::Get().Water}, false);

	FBuiltWater& Built = BuiltWater.Add(Index);
	Built.Index = Index;
	Built.Mesh = Component;
	for (const FSingaporeRing& Ring : W.Clip)
	{
		if (ACesiumCartographicPolygon* P = SpawnClipPolygon(Ring)) Built.ClipPolygons.Add(P);
	}
	bClipDirty = true;
	UE_LOG(LogSingapore, Display, TEXT("Eau : %s (%s) posée à %.1f m"), *W.Name, *W.Kind, Surface);
	return true;
}

// ---------------------------------------------------------------------------
// Éclairage de nuit
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::UpdateLights()
{
	const ASingaporeEnvironment* Environment = ASingaporeEnvironment::Find(this);
	const float Night = Environment ? static_cast<float>(Environment->GetNightFactor()) : 0.f;
	FSingaporeAssets::Get().SetNight(Night);

	const bool bOn = Night > 0.05f;
	const double MaxDistCm = LampLightRadiusM * 100.0;
	for (TPair<FIntPoint, FBuiltCell>& Pair : Cells)
	{
		const bool bNear = bOn && FVector::Distance(Pair.Value.Center, CameraLocation) < MaxDistCm;
		for (USpotLightComponent* Light : Pair.Value.LampLights)
		{
			if (Light->IsVisible() != bNear)
			{
				Light->SetVisibility(bNear);
			}
			if (bNear)
			{
				Light->SetIntensity(1800.f * Night); // LED de voirie : ~1 500–2 000 cd sous la tête
			}
		}
	}
}
