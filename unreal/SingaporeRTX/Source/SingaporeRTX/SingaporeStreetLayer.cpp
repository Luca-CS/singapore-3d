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
		// Raster de découpe deux fois plus fin (SSE 2 → 1) : moins de débordement sur les tuiles
		// grossières affichées pendant le chargement. -ClipSSE= pour comparer.
		double ClipSse = 1.0;
		FParse::Value(FCommandLine::Get(), TEXT("ClipSSE="), ClipSse);
		ClipOverlay->SetMaximumScreenSpaceError(ClipSse);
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
		WaterTimer = 0.25;
		UpdateWater();
	}

	UpdateLights();

	UpdateShopfronts(); // à chaque image : IsBusy() doit refléter un chantier en attente

	// Une seule découpe par fenêtre complète (toutes ses cellules construites).
	ClipRefreshTimer -= DeltaSeconds;
	if (bClipDirty && ClipRefreshTimer <= 0.0 && !bWantsMoreCells && !bWantsMoreWater && PendingCells.Num() == 0 && !bRebuilding)
	{
		RefreshClipping();
	}

	// Montrer les cellules une fois leurs textures de découpe chargées sur les tuiles.
	if (RevealTimer >= 0.0)
	{
		RevealTimer += DeltaSeconds;
		const ACesium3DTileset* Tiles = Tileset();
		if ((RevealTimer > 0.5 && (!Tiles || Tiles->GetLoadProgress() >= 99.0f)) || RevealTimer > 4.0)
		{
			RevealCells();
		}
	}
}

// ---------------------------------------------------------------------------
// Rez-de-chaussée procéduraux (jalon 4b, prototype sur Chinatown, SPEC §9a)
// ---------------------------------------------------------------------------

void ASingaporeStreetLayer::UpdateShopfronts()
{
	bShopsPending = false;
	// Prototype du jalon 4b, coupé par -NoShopfronts (voir docs/BUGS.md, E).
	static const bool bEnabled = !FParse::Param(FCommandLine::Get(), TEXT("NoShopfronts"));
	if (!bEnabled)
	{
		return;
	}
	const ACesiumGeoreference* Geo = Georeference();
	if (!WorldData.IsValid() || WorldData->Buildings.Num() == 0 || !FSingaporeAssets::Get().ShopBox || !Geo)
	{
		return;
	}
	if (bRebuilding)
	{
		StepRebuild();
		return;
	}
	const FVector2D Cam = SingaporeData::ToLocal(CameraLonLat);
	// Au-dessus de 300 m les devantures (3 m de haut) ne se voient plus : rien à construire.
	if (FVector2D::Distance(Cam, ShopCentreLocal) < ShopfrontRadiusM * 0.5
		|| Geo->TransformUnrealPositionToLongitudeLatitudeHeight(CameraLocation).Z > 300.0)
	{
		return;
	}
	bShopsPending = true;
	// Construit avant la découpe de la fenêtre : un seul Refresh pour les cellules et les bâtiments.
	if (!bLoadingWorld && PendingCells.Num() == 0 && !bWantsMoreCells && !bWantsMoreWater)
	{
		bRebuilding = true;
		RebuildCentre = Cam;
		RebuildIndex = 0;
		RebuildMs = 0.0;
		RebuildBays = RebuildBuildings = 0;
		NextShopComponents.Reset();
		NextBuildingClips.Reset();
		NextShops = NextPillars = nullptr;
		RebuildMesh = MakeShared<FSingaporeMeshData>();
		StepRebuild();
	}
}

void ASingaporeStreetLayer::StepRebuild()
{
	bShopsPending = true;
	const double Start = FPlatformTime::Seconds();
	const int32 Num = WorldData->Buildings.Num();
	while (RebuildIndex < Num && (FPlatformTime::Seconds() - Start) * 1000.0 < 3.0)
	{
		const int32 End = FMath::Min(Num, RebuildIndex + 16);
		BuildShopfronts(RebuildCentre, RebuildIndex, End);
		BuildReplacementBuildings(RebuildCentre, RebuildIndex, End, false);
		RebuildIndex = End;
	}
	const bool bDone = RebuildIndex >= Num;
	if (bDone)
	{
		BuildReplacementBuildings(RebuildCentre, Num, Num, true);
	}
	RebuildMs += (FPlatformTime::Seconds() - Start) * 1000.0;
	if (!bDone)
	{
		return;
	}

	// Échange : l'ancien jeu part, le nouveau attend la découpe (un seul Refresh avec les cellules).
	for (UActorComponent* Component : ShopComponents)
	{
		if (Component) Component->DestroyComponent();
	}
	for (ACesiumCartographicPolygon* Polygon : BuildingClips)
	{
		if (Polygon) Polygon->Destroy();
	}
	ShopComponents = MoveTemp(NextShopComponents);
	BuildingClips = MoveTemp(NextBuildingClips);
	ShopCentreLocal = RebuildCentre;
	RebuildMesh.Reset();
	NextShops = NextPillars = nullptr;
	bRebuilding = false;
	bShopsPending = false;
	SetShopsVisible(false); // montrés avec les cellules, une fois les tuiles découpées
	bShopsHidden = bClippingEnabled;
	bClipDirty = true;
	UE_LOG(LogSingapore, Display, TEXT("Rez-de-chaussée : %d travées, bâtiments générés : %d (%.0f ms étalées)"), RebuildBays, RebuildBuildings, RebuildMs);
}

void ASingaporeStreetLayer::BuildShopfronts(const FVector2D& CentreLocal, int32 Begin, int32 End)
{
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	UHierarchicalInstancedStaticMeshComponent*& Shops = NextShops;
	UHierarchicalInstancedStaticMeshComponent*& Pillars = NextPillars;

	// Lumières intérieures (blanc chaud, ambre, néon froid) et enseignes (rouge, or, blanc, vert, bleu).
	static const FLinearColor Interiors[] = {
		{1.0f, 0.78f, 0.52f}, {1.0f, 0.62f, 0.3f}, {0.85f, 0.9f, 1.0f}, {1.0f, 0.88f, 0.7f}, {1.0f, 0.45f, 0.3f}};
	static const FLinearColor Signs[] = {
		{0.75f, 0.06f, 0.04f}, {0.85f, 0.6f, 0.12f}, {0.9f, 0.88f, 0.82f}, {0.08f, 0.4f, 0.18f}, {0.08f, 0.2f, 0.55f}, {0.1f, 0.08f, 0.07f}};
	static const TSet<FString> Skip = {TEXT("roof"), TEXT("construction"), TEXT("train_station"), TEXT("pavilion"),
		TEXT("service"), TEXT("garage"), TEXT("toilets"), TEXT("temple"), TEXT("church")};

	int32& NumBays = RebuildBays;
	for (int32 Bi = Begin; Bi < End; ++Bi)
	{
		const FSingaporeBuilding& B = WorldData->Buildings[Bi];
		if (Skip.Contains(B.Kind) || B.HeightM < 4.f || B.Points.Num() < 3
			|| FVector2D::Distance(SingaporeData::ToLocal(B.Points[0]), CentreLocal) > ShopfrontRadiusM + 50.0)
		{
			continue;
		}
		TArray<FVector2D> L;
		L.Reserve(B.Points.Num());
		for (const FVector2D& P : B.Points)
		{
			L.Add(SingaporeData::ToLocal(P));
		}
		if (L.Num() > 3 && L[0].Equals(L.Last(), 0.01))
		{
			L.Pop();
		}
		if (FVector2D::Distance(L[0], CentreLocal) > ShopfrontRadiusM)
		{
			continue;
		}
		double Area2 = 0.0;
		for (int32 i = 0, j = L.Num() - 1; i < L.Num(); j = i++)
		{
			Area2 += L[j].X * L[i].Y - L[i].X * L[j].Y;
		}
		const double Outward = Area2 > 0.0 ? 1.0 : -1.0; // anneau direct : l'extérieur est à droite

		FRandomStream Rand(static_cast<int32>(B.Id & 0x7fffffff));
		for (int32 i = 0; i < L.Num(); ++i)
		{
			const FVector2D A = L[i];
			const FVector2D C = L[(i + 1) % L.Num()];
			const double Len = FVector2D::Distance(A, C);
			if (Len < 4.0)
			{
				continue;
			}
			const FVector2D Dir = (C - A) / Len;
			const FVector2D N = FVector2D(Dir.Y, -Dir.X) * Outward;

			// Façade sur rue seulement : à 4 m devant, ciel ouvert au-dessus du sol (pas de mur mitoyen).
			const FVector2D Probe = (A + C) * 0.5 + N * 4.0;
			double Ground = 0.0, Top = 0.0;
			if (!TraceGroundHeight(SingaporeData::ToLonLat(Probe), false, Ground)
				|| !TraceGroundHeight(SingaporeData::ToLonLat(Probe), true, Top) || Top > Ground + 5.0)
			{
				continue;
			}
			// Sol = le plus bas de plusieurs sondes : là où la tuile n'a pas de collision au sol, le
			// rayon tiré d'en dessous touche d'abord une verrière ou un toit (travées flottantes).
			for (const double Ahead : {1.5, 6.0, 9.0})
			{
				for (const double Along : {0.2, 0.5, 0.8})
				{
					double H = 0.0;
					if (TraceGroundHeight(SingaporeData::ToLonLat(A + (C - A) * Along + N * Ahead), false, H))
					{
						Ground = FMath::Min(Ground, H);
					}
				}
			}

			const int32 Bays = FMath::Max(1, FMath::FloorToInt(Len / 4.6));
			const double W = Len / Bays;
			for (int32 k = 0; k <= Bays; ++k)
			{
				const double S = k * W;
				const bool bInBay = k < Bays;
				const FVector2D Edge = A + Dir * S;
				const FVector2D Mid = A + Dir * (S + W * 0.5);
				double G = Ground;
				TraceGroundHeight(SingaporeData::ToLonLat((bInBay ? Mid : Edge) + N * 1.0), false, G);
				if (FMath::Abs(G - Ground) > 1.0)
				{
					G = Ground;
				}

				const FVector Origin = ToUnreal(SingaporeData::ToLonLat(bInBay ? Mid : Edge), G);
				const FVector X = (ToUnreal(SingaporeData::ToLonLat(Mid + Dir), G) - ToUnreal(SingaporeData::ToLonLat(Mid), G)).GetSafeNormal();
				const FVector Up = (ToUnreal(SingaporeData::ToLonLat(Mid), G + 1.0) - ToUnreal(SingaporeData::ToLonLat(Mid), G)).GetSafeNormal();
				const FVector Out = (ToUnreal(SingaporeData::ToLonLat(Mid + N), G) - ToUnreal(SingaporeData::ToLonLat(Mid), G)).GetSafeNormal();
				const FQuat Rot = FRotationMatrix::MakeFromXZ(X, Up).ToQuat();

				if (!Pillars)
				{
					Pillars = MakeInstances(Assets.PillarBox, true);
					Shops = MakeInstances(Assets.ShopBox, false, 5);
					SetComponentsVisible({Pillars, Shops}, false); // en coulisse jusqu'à l'échange
					NextShopComponents.Add(Pillars);
					NextShopComponents.Add(Shops);
				}
				// Pilier enduit à chaque limite de travée (rythme des shophouses).
				Pillars->AddInstance(FTransform(Rot, Origin + Out * 30.0 + Up * 170.0, FVector(0.45, 0.45, 3.4)), true);
				if (!bInBay)
				{
					continue;
				}
				++NumBays;

				// Vitrine : éclairée la nuit, une sur quatre fermée.
				const FLinearColor In = Interiors[Rand.RandRange(0, UE_ARRAY_COUNT(Interiors) - 1)];
				const float Glow = Rand.FRand() < 0.25f ? 0.f : Rand.FRandRange(0.6f, 1.5f);
				const int32 Shop = Shops->AddInstance(FTransform(Rot, Origin + Out * 25.0 + Up * 140.0, FVector(W - 0.7, 0.12, 2.3)), true);
				const float ShopData[5] = {In.R, In.G, In.B, Glow, 0.f};
				Shops->SetCustomData(Shop, ShopData);

				// Enseigne au-dessus de l'entrée, éclairée doucement.
				const FLinearColor Sg = Signs[Rand.RandRange(0, UE_ARRAY_COUNT(Signs) - 1)];
				const int32 Sign = Shops->AddInstance(FTransform(Rot, Origin + Out * 38.0 + Up * 305.0, FVector(W - 0.9, 0.15, 0.55)), true);
				const float SignData[5] = {Sg.R, Sg.G, Sg.B, Rand.FRandRange(0.15f, 0.5f), 1.f};
				Shops->SetCustomData(Sign, SignData);
			}
		}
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
	if (FVector2D::Distance(CamLocal, WindowCentre) > WindowStepM)
	{
		WindowCentre = CamLocal; // les cellules sorties de la fenêtre partiront au prochain RefreshClipping
		FailedWater.Reset(); // nouvelle fenêtre : les plans d'eau abandonnés ont droit à de nouveaux essais
		WaterAttempts.Reset();
		bWantsMoreWater = true;
	}
	const int32 Reach = FMath::CeilToInt(RadiusM / SingaporeData::CellSizeM) + 1;
	const FIntPoint Center = SingaporeData::CellOf(SingaporeData::ToLonLat(WindowCentre));

	auto CellDistance = [&](const FIntPoint& Key)
	{
		const FVector2D CellCenter((Key.X + 0.5) * SingaporeData::CellSizeM, (Key.Y + 0.5) * SingaporeData::CellSizeM);
		return FVector2D::Distance(CellCenter, WindowCentre);
	};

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
		if (Loaded && CellDistance(Key) <= RadiusM)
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
	BuildUnderlay(Cell, Built);
	if (bClippingEnabled && Built.ClipPolygons.Num() > 0)
	{
		SetCellVisible(Built, false);
		HiddenCells.Add(Cell.Key);
	}
}

void ASingaporeStreetLayer::BuildUnderlay(const FSingaporeCell& Cell, FBuiltCell& Built)
{
	// Sous-couche : un sol de pavés 0,4 m sous le sol des tuiles, sur toute la cellule. Invisible
	// là où la tuile existe ; elle bouche les trous de la découpe quand les tuiles sont encore
	// grossières (en mouvement, la découpe raster déborde des routes et des bâtiments, et l'on
	// voyait le vide sous la ville, en bleu). Hauteurs par traçage depuis le dessous, comme les routes.
	static const bool bUnderlay = !FParse::Param(FCommandLine::Get(), TEXT("NoUnderlay"));
	if (!bUnderlay || (!bClippingEnabled && !ClipOverlay))
	{
		return;
	}
	constexpr int32 N = 32; // 250 m / 32 ≈ 7,8 m entre sommets
	const double Step = SingaporeData::CellSizeM / N;
	const FVector2D Origin(Cell.Key.X * SingaporeData::CellSizeM, Cell.Key.Y * SingaporeData::CellSizeM);
	TArray<double> H;
	TArray<bool> Ok;
	H.SetNumZeroed((N + 1) * (N + 1));
	Ok.SetNumZeroed((N + 1) * (N + 1));
	int32 Found = 0;
	for (int32 y = 0; y <= N; ++y)
	{
		for (int32 x = 0; x <= N; ++x)
		{
			double V = 0.0;
			if (TraceGroundHeight(SingaporeData::ToLonLat(Origin + FVector2D(x * Step, y * Step)), false, V))
			{
				H[y * (N + 1) + x] = V;
				Ok[y * (N + 1) + x] = true;
				++Found;
			}
		}
	}
	if (Found < (N + 1) * (N + 1) / 4)
	{
		return; // tuiles pas prêtes : pas de sous-couche plutôt qu'une sous-couche fausse
	}
	// Minimum sur le voisinage 3×3 : un auvent ou un tablier touché par le traçage ne soulève pas la
	// sous-couche ; les sommets sans traçage prennent le minimum de leurs voisins.
	TArray<double> Low;
	TArray<bool> LowOk;
	Low.SetNumZeroed(H.Num());
	LowOk.SetNumZeroed(H.Num());
	for (int32 y = 0; y <= N; ++y)
	{
		for (int32 x = 0; x <= N; ++x)
		{
			double MinH = TNumericLimits<double>::Max();
			for (int32 dy = -1; dy <= 1; ++dy)
			{
				for (int32 dx = -1; dx <= 1; ++dx)
				{
					const int32 X = x + dx, Y = y + dy;
					if (X >= 0 && Y >= 0 && X <= N && Y <= N && Ok[Y * (N + 1) + X]) MinH = FMath::Min(MinH, H[Y * (N + 1) + X]);
				}
			}
			if (MinH < TNumericLimits<double>::Max()) { Low[y * (N + 1) + x] = MinH; LowOk[y * (N + 1) + x] = true; }
		}
	}

	FSingaporeMeshData Mesh;
	TArray<int32> Index;
	Index.Init(INDEX_NONE, H.Num());
	const FVector3f Up = FVector3f((ToUnreal(SingaporeData::ToLonLat(Origin), 1.0) - ToUnreal(SingaporeData::ToLonLat(Origin), 0.0)).GetSafeNormal());
	for (int32 i = 0; i < H.Num(); ++i)
	{
		if (!LowOk[i]) continue;
		const FVector2D L = Origin + FVector2D((i % (N + 1)) * Step, (i / (N + 1)) * Step);
		Index[i] = Mesh.AddVertex(FVector3f(ToUnreal(SingaporeData::ToLonLat(L), Low[i] - 0.4) - GetActorLocation()), Up, FVector2f(L.X, L.Y));
	}
	for (int32 y = 0; y < N; ++y)
	{
		for (int32 x = 0; x < N; ++x)
		{
			const int32 a = Index[y * (N + 1) + x], b = Index[y * (N + 1) + x + 1], c = Index[(y + 1) * (N + 1) + x + 1], d = Index[(y + 1) * (N + 1) + x];
			if (a == INDEX_NONE || b == INDEX_NONE || c == INDEX_NONE || d == INDEX_NONE) continue;
			for (const FIntVector& T : {FIntVector(a, b, c), FIntVector(a, c, d)})
			{
				const FVector3f Cross = FVector3f::CrossProduct(Mesh.Positions[T.Y] - Mesh.Positions[T.X], Mesh.Positions[T.Z] - Mesh.Positions[T.X]);
				if (FVector3f::DotProduct(Cross, Up) >= 0.f) Mesh.AddTriangle(0, T.X, T.Y, T.Z); else Mesh.AddTriangle(0, T.X, T.Z, T.Y);
			}
		}
	}
	if (Mesh.Positions.Num() == 0)
	{
		return;
	}
	UProceduralMeshComponent* Component = NewObject<UProceduralMeshComponent>(this);
	Component->SetupAttachment(RootComponent);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->SetCastShadow(false);
	Component->SetCustomDepthStencilValue(1);
	Component->SetRenderCustomDepth(true);
	Component->RegisterComponent();
	Mesh.ApplyTo(Component, {FSingaporeAssets::Get().Sidewalk}, false);
	Built.Components.Add(Component);
}

void ASingaporeStreetLayer::SetCellVisible(FBuiltCell& Cell, bool bVisible)
{
	for (UActorComponent* Component : Cell.Components)
	{
		if (USceneComponent* Scene = Cast<USceneComponent>(Component))
		{
			Scene->SetVisibility(bVisible, true);
		}
	}
}

void ASingaporeStreetLayer::SetComponentsVisible(std::initializer_list<UActorComponent*> Components, bool bVisible)
{
	for (UActorComponent* Component : Components)
	{
		if (USceneComponent* Scene = Cast<USceneComponent>(Component)) Scene->SetVisibility(bVisible, true);
	}
}

void ASingaporeStreetLayer::SetShopsVisible(bool bVisible)
{
	for (UActorComponent* Component : ShopComponents)
	{
		if (USceneComponent* Scene = Cast<USceneComponent>(Component))
		{
			Scene->SetVisibility(bVisible, true);
		}
	}
}

void ASingaporeStreetLayer::RevealCells()
{
	if (bShopsHidden && bClippingEnabled)
	{
		SetShopsVisible(true);
	}
	bShopsHidden = false;
	for (const FIntPoint& Key : HiddenCells)
	{
		if (FBuiltCell* Cell = Cells.Find(Key))
		{
			SetCellVisible(*Cell, true);
		}
	}
	HiddenCells.Reset();
	RevealTimer = -1.0;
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
					// Pas de dalle de trottoir : les tuiles ont déjà le leur, non découpé, et deux surfaces
					// bosselées superposées s'entremêlaient (docs/BUGS.md, groupe B). On garde la bordure,
					// qui borde la découpe de la chaussée.
					(void)OutA; (void)OutB;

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

bool ASingaporeStreetLayer::IsUnderBuilding(const FVector2D& LonLat)
{
	if (!WorldData.IsValid())
	{
		return false;
	}
	constexpr double GridM = 50.0;
	if (!bBuildingGridReady)
	{
		bBuildingGridReady = true;
		for (int32 i = 0; i < WorldData->Buildings.Num(); ++i)
		{
			FBox2D Box(ForceInit);
			for (const FVector2D& P : WorldData->Buildings[i].Points) Box += SingaporeData::ToLocal(P);
			for (int32 x = FMath::FloorToInt(Box.Min.X / GridM); x <= FMath::FloorToInt(Box.Max.X / GridM); ++x)
				for (int32 y = FMath::FloorToInt(Box.Min.Y / GridM); y <= FMath::FloorToInt(Box.Max.Y / GridM); ++y)
					BuildingGrid.FindOrAdd(FIntPoint(x, y)).Add(i);
		}
	}
	const FVector2D L = SingaporeData::ToLocal(LonLat);
	const TArray<int32>* Candidates = BuildingGrid.Find(FIntPoint(FMath::FloorToInt(L.X / GridM), FMath::FloorToInt(L.Y / GridM)));
	if (!Candidates)
	{
		return false;
	}
	for (const int32 i : *Candidates)
	{
		const TArray<FVector2D>& Pts = WorldData->Buildings[i].Points;
		bool bInside = false;
		for (int32 a = 0, b = Pts.Num() - 1; a < Pts.Num(); b = a++)
		{
			const FVector2D A = SingaporeData::ToLocal(Pts[a]), B = SingaporeData::ToLocal(Pts[b]);
			if ((A.Y > L.Y) != (B.Y > L.Y) && L.X < (B.X - A.X) * (L.Y - A.Y) / (B.Y - A.Y) + A.X)
			{
				bInside = !bInside;
			}
		}
		if (bInside)
		{
			return true;
		}
	}
	return false;
}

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
		// Sous un toit d'après les emprises OSM (atrium, galerie, auvent) : pas de remplacement. Sa
		// découpe trouerait le toit (Marina Bay Sands : arbre de pluie de 15 m sous le centre commercial).
		if (IsUnderBuilding(Tree.LonLat))
		{
			continue;
		}
		double Ground = 0.0;
		if (!TraceGroundHeight(Tree.LonLat, false, Ground))
		{
			continue;
		}

		// Posé sur une canopée ou un toit ? En forêt (Bukit Timah) le maillage est drapé sur les
		// cimes : le traçage « sol » s'arrête au sommet des arbres et l'arbre flottait dessus. On
		// compare au sol le plus bas à 12 m alentour ; plus de 3,5 m d'écart = pas le vrai sol.
		{
			const FVector2D Centre = SingaporeData::ToLocal(Tree.LonLat);
			double Lowest = Ground;
			for (int32 q = 0; q < 6; ++q)
			{
				double H = 0.0;
				const FVector2D P = Centre + FVector2D(FMath::Cos(q * PI / 3.0), FMath::Sin(q * PI / 3.0)) * 12.0;
				if (TraceGroundHeight(SingaporeData::ToLonLat(P), false, H)) Lowest = FMath::Min(Lowest, H);
			}
			if (Ground - Lowest > 3.5)
			{
				continue;
			}
		}

		// Arbre à ciel ouvert ? Au centre et sur le pourtour de la découpe, la surface vue d'en haut
		// ne doit pas dépasser la couronne : sinon c'est un toit, un auvent ou une façade, qu'on ne
		// découpe pas (et l'arbre, caché ou sur un toit-jardin, n'est pas posé).
		// Remplacement des arbres Google : la découpe couvre toute la couronne (×1,1, au moins
		// 2,5 m), pour qu'aucun reste de l'arbre photographié ne traverse le nôtre.
		const double ClipR = FMath::Max(Tree.CrownRadiusM * 1.1, 2.5);
		// Ciel ouvert : rien au-dessus de la couronne (1,3 × hauteur + 4 m), sur 9 sondes. À 1,6 × + 5 m,
		// un arbre sous le toit bas du centre commercial de Marina Bay Sands passait, et sa découpe
		// trouait le toit (trou noir vu d'en haut).
		const double MaxTop = Ground + Tree.HeightM * 1.3 + 4.0;
		const FVector2D C = SingaporeData::ToLocal(Tree.LonLat);
		bool bOpenSky = true;
		for (int32 q = 0; q < 9 && bOpenSky; ++q)
		{
			const FVector2D Offset = q == 0 ? FVector2D::ZeroVector : FVector2D(FMath::Cos(q * PI / 4.0), FMath::Sin(q * PI / 4.0)) * ClipR;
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
		const float R = static_cast<float>(ClipR * 1.05); // la pelouse couvre toute la découpe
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
	// Sans découpe, les bâtiments générés se superposeraient aux tuiles : la touche C montre
	// donc la ville Google d'origine.
	SetShopsVisible(bEnabled);
}

void ASingaporeStreetLayer::RefreshClipping()
{
	// Les cellules sorties de la fenêtre partent maintenant, en même temps que leur découpe :
	// jamais de trou dans les tuiles sans géométrie pour le combler.
	TArray<FIntPoint> ToRemove;
	for (TPair<FIntPoint, FBuiltCell>& Pair : Cells)
	{
		const FVector2D CellCenter((Pair.Key.X + 0.5) * SingaporeData::CellSizeM, (Pair.Key.Y + 0.5) * SingaporeData::CellSizeM);
		if (FVector2D::Distance(CellCenter, WindowCentre) > RadiusM + 125.0)
		{
			ToRemove.Add(Pair.Key);
		}
	}
	for (const FIntPoint& Key : ToRemove)
	{
		DestroyCell(Cells[Key]);
		Cells.Remove(Key);
		HiddenCells.Remove(Key);
	}

	bClipDirty = false;
	ClipRefreshTimer = 3.0;
	RevealTimer = 0.0;
	if (!ClipOverlay)
	{
		RevealCells();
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
		for (ACesiumCartographicPolygon* Polygon : BuildingClips)
		{
			ClipOverlay->Polygons.Add(Polygon);
		}
	}
	if (ClipOverlay->Polygons.Num() == 0)
	{
		ClipOverlay->Deactivate();
		return;
	}
	UE_LOG(LogSingapore, Display, TEXT("Découpe : %d polygones, %d cellules (%d retirées)"), ClipOverlay->Polygons.Num(), Cells.Num(), ToRemove.Num());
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
	// Centré sur la fenêtre (pas la caméra) : l'ensemble des plans d'eau ne change qu'au recentrage,
	// et la découpe attend qu'ils soient tous construits (un Refresh par lot, docs/BUGS.md groupe B).
	const FVector2D Cam = WindowCentre;
	int32 BuiltThisTick = 0;
	bWantsMoreWater = false;
	for (int32 i = 0; i < WorldData->Water.Num(); ++i)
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
		if (BuiltThisTick >= 6)
		{
			bWantsMoreWater = true;
			break;
		}
		if (BuildWater(i))
		{
			++BuiltThisTick;
		}
		else if (++WaterAttempts.FindOrAdd(i) >= 12)
		{
			FailedWater.Add(i);
		}
		else
		{
			bWantsMoreWater = true; // la découpe attend encore un peu ce plan d'eau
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

	// Eau perchée (bassin sur un toit, Rain Oculus de Marina Bay Sands à 39 m) : on garde celle de
	// la tuile. Notre plan d'eau plat remplaçait la vasque de verre par un disque noir vu d'en haut.
	// Comparaison au sol le plus bas tracé à 15 m autour du plan d'eau (petits plans d'eau seulement).
	{
		FBox2D Box(ForceInit);
		for (const FVector2D& V : W.Vertices) Box += SingaporeData::ToLocal(V);
		const double Radius = Box.GetExtent().Size();
		if (Radius < 150.0)
		{
			double Lowest = TNumericLimits<double>::Max();
			for (int32 q = 0; q < 8; ++q)
			{
				const FVector2D P = Box.GetCenter() + FVector2D(FMath::Cos(q * PI / 4.0), FMath::Sin(q * PI / 4.0)) * (Radius + 15.0);
				double H;
				if (TraceGroundHeight(SingaporeData::ToLonLat(P), false, H)) Lowest = FMath::Min(Lowest, H);
			}
			// Seuil absolu en plus : les sondes tombent parfois dans la baie (sol à 1 m) et les étangs
			// au sol de Gardens by the Bay (15 m) passaient pour perchés. Rues et quais du centre :
			// 10 à 20 m de hauteur ellipsoïdale.
			if (Lowest < TNumericLimits<double>::Max() && Surface > Lowest + 8.0 && Surface > 30.0)
			{
				BuiltWater.Add(Index).Index = Index; // traité : ni plan, ni découpe, ni nouvel essai
				UE_LOG(LogSingapore, Display, TEXT("Eau : %s (%s) perchée à %.1f m (sol %.1f m) : celle des tuiles est gardée"),
					*W.Name, *W.Kind, Surface, Lowest);
				return true;
			}
		}
	}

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
