#include "SingaporeTraffic.h"
#include "SingaporeEnvironment.h"
#include "SingaporeMeshes.h"
#include "SingaporeRTX.h"
#include "SingaporeStreetLayer.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SpotLightComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"

namespace
{
	constexpr double CarRadiusM = 420.0;

	FIntPoint EndKey(const FVector& P)
	{
		// Grille de 4 m : les extrémités des tronçons qui se touchent tombent dans la même case ou à côté.
		return FIntPoint(FMath::FloorToInt(P.X / 400.0), FMath::FloorToInt(P.Y / 400.0));
	}

	double ClassSpeed(ESingaporeRoadClass Class)
	{
		switch (Class)
		{
		case ESingaporeRoadClass::Motorway: return 2200.0;
		case ESingaporeRoadClass::Trunk: return 1700.0;
		case ESingaporeRoadClass::Primary: return 1500.0;
		case ESingaporeRoadClass::Secondary: return 1300.0;
		case ESingaporeRoadClass::Tertiary: return 1150.0;
		case ESingaporeRoadClass::Link: return 1100.0;
		default: return 800.0;
		}
	}

	double ClassWeight(ESingaporeRoadClass Class)
	{
		switch (Class)
		{
		case ESingaporeRoadClass::Motorway: return 4.0;
		case ESingaporeRoadClass::Trunk:
		case ESingaporeRoadClass::Primary: return 3.0;
		case ESingaporeRoadClass::Secondary: return 2.0;
		case ESingaporeRoadClass::Tertiary: return 1.5;
		default: return 0.6;
		}
	}

	const FLinearColor CarColours[] = {
		{0.9f, 0.9f, 0.9f}, {0.02f, 0.02f, 0.02f}, {0.55f, 0.56f, 0.58f}, {0.35f, 0.36f, 0.38f},
		{0.6f, 0.02f, 0.02f}, {0.03f, 0.08f, 0.3f}, {0.85f, 0.85f, 0.8f}, {0.15f, 0.15f, 0.16f},
	};
	const FLinearColor TaxiColours[] = {{0.02f, 0.25f, 0.6f}, {0.8f, 0.6f, 0.02f}, {0.05f, 0.05f, 0.05f}, {0.6f, 0.05f, 0.05f}};
	const FLinearColor BusGreen(0.12f, 0.42f, 0.12f);
}

ASingaporeTraffic::ASingaporeTraffic()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	Random.Initialize(20261214);
}

ASingaporeStreetLayer* ASingaporeTraffic::Street() const
{
	return ASingaporeStreetLayer::Find(this);
}

void ASingaporeTraffic::BeginPlay()
{
	Super::BeginPlay();
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	Assets.Initialize(this);

	auto Make = [this](UStaticMesh* Mesh, bool bShadow)
	{
		UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(this);
		C->SetStaticMesh(Mesh);
		C->SetMobility(EComponentMobility::Movable);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->SetCastShadow(bShadow);
		C->SetNumCustomDataFloats(3);
		C->SetCustomDepthStencilValue(1);
		C->SetRenderCustomDepth(true);
		C->SetupAttachment(RootComponent);
		C->RegisterComponent();
		return C;
	};
	CarInstances = Make(Assets.Car, true);
	TaxiInstances = Make(Assets.Taxi, true);
	BusInstances = Make(Assets.Bus, true);
	TrainInstances = Make(Assets.TrainCar, true);
	PedestrianInstances = Make(Assets.Pedestrian, false);

	for (int32 i = 0; i < MaxHeadlights; ++i)
	{
		USpotLightComponent* Light = NewObject<USpotLightComponent>(this);
		Light->SetupAttachment(RootComponent);
		Light->SetMobility(EComponentMobility::Movable);
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(0.f);
		Light->SetLightColor(FLinearColor(1.0f, 0.95f, 0.88f));
		Light->SetAttenuationRadius(3000.f);
		Light->SetSourceRadius(8.f);
		Light->SetOuterConeAngle(32.f);
		Light->SetInnerConeAngle(18.f);
		Light->SetCastShadows(false);
		Light->SetVolumetricScatteringIntensity(0.25f);
		Light->SetVisibility(false);
		Light->RegisterComponent();
		Headlights.Add(Light);
	}
}

void ASingaporeTraffic::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	ASingaporeStreetLayer* Layer = Street();
	if (!Layer || !Layer->GetWorldData())
	{
		return;
	}
	if (!bRoutesReady)
	{
		PrepareRoutes(*Layer->GetWorldData());
	}
	const float Dt = FMath::Min(DeltaSeconds, 0.1f);
	UpdateCars(Dt, *Layer);
	UpdateMovers(Dt, *Layer, Buses, BusRoutes, BusInstances, FMath::RoundToInt(MaxBuses * DensityScale), 1, 11.5, false);
	UpdateMovers(Dt, *Layer, Trains, RailRoutes, TrainInstances, MaxTrains, 4, 23.2, true);
	UpdatePedestrians(Dt, *Layer);
	UpdateHeadlights(*Layer);
}

// ---------------------------------------------------------------------------
// Voitures (jalon 7) : conduite à gauche
// ---------------------------------------------------------------------------

void ASingaporeTraffic::RebuildEndpoints(const ASingaporeStreetLayer& Layer)
{
	Endpoints.Reset();
	for (const TSharedPtr<FSingaporeLaneChunk>& Chunk : Layer.GetLaneChunks())
	{
		if (Chunk->Points.Num() >= 2)
		{
			Endpoints.Add(EndKey(Chunk->Points[0]), Chunk);
			Endpoints.Add(EndKey(Chunk->Points.Last()), Chunk);
		}
	}
	EndpointsVersion = Layer.GetLaneChunksVersion();
}

bool ASingaporeTraffic::SpawnCar(FCar& Car, const ASingaporeStreetLayer& Layer)
{
	const TArray<TSharedPtr<FSingaporeLaneChunk>>& Chunks = Layer.GetLaneChunks();
	if (Chunks.Num() == 0)
	{
		return false;
	}
	for (int32 Attempt = 0; Attempt < 12; ++Attempt)
	{
		const TSharedPtr<FSingaporeLaneChunk>& Chunk = Chunks[Random.RandHelper(Chunks.Num())];
		if (Chunk->Length() < 1500.0 || Random.FRand() * 4.0 > ClassWeight(Chunk->Class))
		{
			continue;
		}
		Car.Chunk = Chunk;
		Car.Direction = Chunk->Oneway == 1 ? 1 : Chunk->Oneway == -1 ? -1 : (Random.FRand() < 0.5f ? 1 : -1);
		const int32 LanesPerDir = Chunk->Oneway ? Chunk->Lanes : FMath::Max(1, Chunk->Lanes / 2);
		Car.Lane = Random.RandHelper(FMath::Max(1, LanesPerDir));
		Car.S = Random.FRandRange(0.0, Chunk->Length());
		Car.TargetSpeed = ClassSpeed(Chunk->Class) * Random.FRandRange(0.85f, 1.1f);
		Car.Speed = Car.TargetSpeed * 0.7;
		Car.bTaxi = Random.FRand() < 0.18f;
		return true;
	}
	return false;
}

bool ASingaporeTraffic::ContinueCar(FCar& Car)
{
	const TSharedPtr<FSingaporeLaneChunk> Current = Car.Chunk.Pin();
	if (!Current)
	{
		return false;
	}
	const FVector End = Car.Direction > 0 ? Current->Points.Last() : Current->Points[0];
	TArray<TPair<TSharedPtr<FSingaporeLaneChunk>, int32>> Options;
	for (int32 dx = -1; dx <= 1; ++dx)
	{
		for (int32 dy = -1; dy <= 1; ++dy)
		{
			const FIntPoint Key = EndKey(End) + FIntPoint(dx, dy);
			for (auto It = Endpoints.CreateConstKeyIterator(Key); It; ++It)
			{
				const TSharedPtr<FSingaporeLaneChunk> Next = It.Value().Pin();
				if (!Next || Next == Current)
				{
					continue;
				}
				// Entrée par le début (sens +1) ou par la fin (sens -1), selon le sens unique.
				if (FVector::DistSquared(Next->Points[0], End) < 400.0 * 400.0 && Next->Oneway != -1)
				{
					Options.Add({Next, 1});
				}
				else if (FVector::DistSquared(Next->Points.Last(), End) < 400.0 * 400.0 && Next->Oneway != 1)
				{
					Options.Add({Next, -1});
				}
			}
		}
	}
	if (Options.Num() == 0)
	{
		// Impasse ou bord de la zone construite : demi-tour si la voie est à double sens.
		if (Current->Oneway == 0)
		{
			Car.Direction = -Car.Direction;
			return true;
		}
		return false;
	}
	const auto& Pick = Options[Random.RandHelper(Options.Num())];
	Car.Chunk = Pick.Key;
	Car.Direction = Pick.Value;
	Car.S = Pick.Value > 0 ? 0.0 : Pick.Key->Length();
	const int32 LanesPerDir = Pick.Key->Oneway ? Pick.Key->Lanes : FMath::Max(1, Pick.Key->Lanes / 2);
	Car.Lane = FMath::Min(Car.Lane, LanesPerDir - 1);
	Car.TargetSpeed = ClassSpeed(Pick.Key->Class) * Random.FRandRange(0.85f, 1.1f);
	return true;
}

FTransform ASingaporeTraffic::CarTransform(const FCar& Car) const
{
	const TSharedPtr<FSingaporeLaneChunk> Chunk = Car.Chunk.Pin();
	if (!Chunk)
	{
		return FTransform::Identity;
	}
	FVector Pos, Dir;
	Chunk->Sample(Car.S, Pos, Dir);
	Dir *= Car.Direction;
	const FVector Right = FVector::CrossProduct(Chunk->Up, Dir).GetSafeNormal();
	const double LaneW = FMath::Max(2.8, Chunk->WidthM / FMath::Max(1, Chunk->Lanes)) * 100.0;
	double Offset;
	if (Chunk->Oneway != 0)
	{
		Offset = (Car.Lane + 0.5 - Chunk->Lanes * 0.5) * LaneW;
	}
	else
	{
		Offset = -(Car.Lane + 0.5) * LaneW; // Singapour roule à gauche
	}
	return FTransform(FRotationMatrix::MakeFromXZ(Dir, Chunk->Up).ToQuat(), Pos + Right * Offset + Chunk->Up * 2.0);
}

void ASingaporeTraffic::UpdateCars(float DeltaSeconds, const ASingaporeStreetLayer& Layer)
{
	if (EndpointsVersion != Layer.GetLaneChunksVersion())
	{
		RebuildEndpoints(Layer);
	}
	const int32 Target = FMath::Min(MaxCars, FMath::RoundToInt(Layer.GetLaneChunks().Num() * 1.2f * DensityScale));
	const FVector Cam = FVector(SingaporeData::ToLocal(Layer.GetCameraLonLat()), 0.0);

	// Ajouter ou retirer des voitures pour suivre la densité voulue.
	while (Cars.Num() < Target)
	{
		FCar Car;
		if (!SpawnCar(Car, Layer)) break;
		Cars.Add(Car);
	}
	while (Cars.Num() > Target)
	{
		Cars.Pop();
	}

	// Suivi simple : on ralentit derrière la voiture qui précède sur la même file.
	TMap<const FSingaporeLaneChunk*, TArray<int32>> ByChunk;
	for (int32 i = 0; i < Cars.Num(); ++i)
	{
		if (const TSharedPtr<FSingaporeLaneChunk> C = Cars[i].Chunk.Pin())
		{
			ByChunk.FindOrAdd(C.Get()).Add(i);
		}
	}

	TArray<FTransform> CarXf, TaxiXf;
	TArray<FLinearColor> CarCol, TaxiCol;
	for (int32 i = 0; i < Cars.Num(); ++i)
	{
		FCar& Car = Cars[i];
		TSharedPtr<FSingaporeLaneChunk> Chunk = Car.Chunk.Pin();
		if (!Chunk)
		{
			if (!SpawnCar(Car, Layer)) continue;
			Chunk = Car.Chunk.Pin();
		}

		double Gap = 1e9;
		if (const TArray<int32>* Same = ByChunk.Find(Chunk.Get()))
		{
			for (const int32 j : *Same)
			{
				const FCar& Other = Cars[j];
				if (j == i || Other.Direction != Car.Direction || Other.Lane != Car.Lane) continue;
				const double Ahead = (Other.S - Car.S) * Car.Direction;
				if (Ahead > 0.0) Gap = FMath::Min(Gap, Ahead);
			}
		}
		const double Desired = Gap < 900.0 ? 0.0 : Gap < 2500.0 ? Car.TargetSpeed * (Gap - 900.0) / 1600.0 : Car.TargetSpeed;
		Car.Speed = FMath::FInterpTo(Car.Speed, Desired, DeltaSeconds, Desired < Car.Speed ? 4.0 : 1.2);
		Car.S += Car.Speed * DeltaSeconds * Car.Direction;

		if (Car.S < 0.0 || Car.S > Chunk->Length())
		{
			if (!ContinueCar(Car) && !SpawnCar(Car, Layer))
			{
				continue;
			}
		}

		const FTransform Xf = CarTransform(Car);
		Car.Position = Xf.GetLocation();
		Car.Forward = Xf.GetRotation().GetForwardVector();
		const FVector2D LonLat = SingaporeData::ToLocal(FVector2D::ZeroVector); // (repère non utilisé ici)
		(void)LonLat;
		const FLinearColor Colour = Car.bTaxi ? TaxiColours[(i / 3) % UE_ARRAY_COUNT(TaxiColours)] : CarColours[i % UE_ARRAY_COUNT(CarColours)];
		(Car.bTaxi ? TaxiXf : CarXf).Add(Xf);
		(Car.bTaxi ? TaxiCol : CarCol).Add(Colour);
	}

	auto Apply = [](UInstancedStaticMeshComponent* C, const TArray<FTransform>& Xf, const TArray<FLinearColor>& Col)
	{
		if (C->GetInstanceCount() != Xf.Num())
		{
			C->ClearInstances();
			C->AddInstances(Xf, false, true);
		}
		else
		{
			C->BatchUpdateInstancesTransforms(0, Xf, true, true);
		}
		for (int32 i = 0; i < Col.Num(); ++i)
		{
			C->SetCustomDataValue(i, 0, Col[i].R, false);
			C->SetCustomDataValue(i, 1, Col[i].G, false);
			C->SetCustomDataValue(i, 2, Col[i].B, i == Col.Num() - 1);
		}
	};
	Apply(CarInstances, CarXf, CarCol);
	Apply(TaxiInstances, TaxiXf, TaxiCol);
	(void)Cam;
}

void ASingaporeTraffic::UpdateHeadlights(const ASingaporeStreetLayer& Layer)
{
	const ASingaporeEnvironment* Env = ASingaporeEnvironment::Find(this);
	const float Night = Env ? static_cast<float>(Env->GetNightFactor()) : 0.f;
	if (Night < 0.1f)
	{
		for (USpotLightComponent* L : Headlights) if (L->IsVisible()) L->SetVisibility(false);
		return;
	}
	// Les voitures les plus proches de la caméra reçoivent de vrais phares (MegaLights).
	const FVector CamLonLatWorld = Layer.ToUnreal(Layer.GetCameraLonLat(), 0.0);
	TArray<TPair<double, int32>> Near;
	for (int32 i = 0; i < Cars.Num(); ++i)
	{
		Near.Add({FVector::DistSquared2D(Cars[i].Position, CamLonLatWorld), i});
	}
	Near.Sort([](const auto& A, const auto& B) { return A.Key < B.Key; });
	for (int32 l = 0; l < Headlights.Num(); ++l)
	{
		USpotLightComponent* Light = Headlights[l];
		if (l >= Near.Num())
		{
			Light->SetVisibility(false);
			continue;
		}
		const FCar& Car = Cars[Near[l].Value];
		Light->SetWorldLocationAndRotation(Car.Position + Car.Forward * 240.0 + FVector(0, 0, 70.0),
			(Car.Forward - FVector(0, 0, 0.08)).Rotation());
		// 7000 cd blanchissaient la voiture de devant (≈ 400 lx à 4 m) : 1500 cd ≈ 90 lx, comme un vrai feu de croisement.
		Light->SetIntensity(1500.f * Night);
		Light->SetVisibility(true);
	}
}

// ---------------------------------------------------------------------------
// Bus et MRT (jalon 8)
// ---------------------------------------------------------------------------

void ASingaporeTraffic::PrepareRoutes(const FSingaporeWorldData& Data)
{
	auto Build = [](const TArray<FVector2D>& LonLat, FRoute& Route)
	{
		for (const FVector2D& P : LonLat)
		{
			const FVector2D L = SingaporeData::ToLocal(P);
			if (Route.Local.Num() && FVector2D::Distance(Route.Local.Last(), L) < 0.5) continue;
			Route.Distance.Add(Route.Local.Num() ? Route.Distance.Last() + FVector2D::Distance(Route.Local.Last(), L) : 0.0);
			Route.Local.Add(L);
		}
	};
	for (const FSingaporeBusRoute& Bus : Data.BusRoutes)
	{
		FRoute Route;
		Build(Bus.Points, Route);
		if (Route.Local.Num() < 2) continue;
		// Abscisse de chaque arrêt : sommet le plus proche du tracé.
		for (const FVector2D& Stop : Bus.Stops)
		{
			const FVector2D L = SingaporeData::ToLocal(Stop);
			double Best = 1e18; int32 BestI = 0;
			for (int32 i = 0; i < Route.Local.Num(); ++i)
			{
				const double D = FVector2D::DistSquared(Route.Local[i], L);
				if (D < Best) { Best = D; BestI = i; }
			}
			if (Best < 40.0 * 40.0) Route.StopAt.Add(Route.Distance[BestI]);
		}
		Route.StopAt.Sort();
		Route.Colour = BusGreen;
		BusRoutes.Add(MoveTemp(Route));
	}
	for (const FSingaporeRail& Rail : Data.Rails)
	{
		if (!Rail.bElevated) continue;
		FRoute Route;
		Build(Rail.Points, Route);
		if (Route.Local.Num() < 2 || Route.Distance.Last() < 250.0) continue;
		Route.Colour = Rail.Colour;
		Route.bElevated = true;
		RailRoutes.Add(MoveTemp(Route));
	}
	bRoutesReady = true;
	UE_LOG(LogSingapore, Display, TEXT("Trafic : %d trajets de bus, %d tronçons de MRT aériens"), BusRoutes.Num(), RailRoutes.Num());
}

bool ASingaporeTraffic::RoutePoint(const FRoute& Route, double S, FVector2D& OutLocal, FVector2D& OutDir) const
{
	if (Route.Local.Num() < 2) return false;
	S = FMath::Clamp(S, 0.0, Route.Distance.Last());
	int32 i = FMath::Clamp(int32(Algo::UpperBound(Route.Distance, S)) - 1, 0, Route.Local.Num() - 2);
	const double Seg = FMath::Max(Route.Distance[i + 1] - Route.Distance[i], 1e-3);
	OutLocal = FMath::Lerp(Route.Local[i], Route.Local[i + 1], (S - Route.Distance[i]) / Seg);
	OutDir = (Route.Local[i + 1] - Route.Local[i]).GetSafeNormal();
	return true;
}

bool ASingaporeTraffic::PlaceMover(FMover& Mover, const ASingaporeStreetLayer& Layer, TArray<FRoute>& Routes, bool bTrain)
{
	const FVector2D Cam = SingaporeData::ToLocal(Layer.GetCameraLonLat());
	const double Radius = bTrain ? 1500.0 : 450.0;
	for (int32 Attempt = 0; Attempt < 40 && Routes.Num(); ++Attempt)
	{
		const int32 R = Random.RandHelper(Routes.Num());
		const FRoute& Route = Routes[R];
		// Un sommet du tracé dans le rayon.
		const int32 Start = Random.RandHelper(Route.Local.Num());
		for (int32 k = 0; k < Route.Local.Num(); k += FMath::Max(1, Route.Local.Num() / 60))
		{
			const int32 i = (Start + k) % Route.Local.Num();
			if (FVector2D::Distance(Route.Local[i], Cam) < Radius)
			{
				Mover.Route = R;
				Mover.S = Route.Distance[i];
				Mover.Direction = bTrain ? (Random.FRand() < 0.5f ? 1 : -1) : 1;
				Mover.Speed = bTrain ? 16.0 : 9.0;
				Mover.Wait = 0.0;
				Mover.NextStop = Algo::UpperBound(Route.StopAt, Mover.S);
				Mover.Colour = Route.Colour;
				return true;
			}
		}
	}
	return false;
}

void ASingaporeTraffic::UpdateMovers(float DeltaSeconds, const ASingaporeStreetLayer& Layer, TArray<FMover>& Movers, TArray<FRoute>& Routes,
	UInstancedStaticMeshComponent* Instances, int32 MaxCount, int32 CarsPerMover, double CarLengthM, bool bTrain)
{
	const FVector2D Cam = SingaporeData::ToLocal(Layer.GetCameraLonLat());
	const double Radius = bTrain ? 1800.0 : 600.0;

	while (Movers.Num() < MaxCount)
	{
		FMover M;
		if (!PlaceMover(M, Layer, Routes, bTrain)) break;
		Movers.Add(M);
	}
	while (Movers.Num() > MaxCount) Movers.Pop();

	TArray<FTransform> Xf;
	TArray<FLinearColor> Col;
	for (FMover& M : Movers)
	{
		const FRoute& Route = Routes[M.Route];
		if (M.Wait > 0.0)
		{
			M.Wait -= DeltaSeconds;
		}
		else
		{
			M.S += M.Speed * DeltaSeconds * M.Direction;
			if (!bTrain && M.NextStop < Route.StopAt.Num() && M.S >= Route.StopAt[M.NextStop])
			{
				M.Wait = 8.0; // arrêt de bus
				++M.NextStop;
			}
		}
		const double Len = Route.Distance.Last();
		if (M.S < 0.0 || M.S > Len)
		{
			if (bTrain) { M.Direction = -M.Direction; M.S = FMath::Clamp(M.S, 0.0, Len); }
			else if (!PlaceMover(M, Layer, Routes, bTrain)) continue;
		}
		FVector2D Here, Dir;
		RoutePoint(Routes[M.Route], M.S, Here, Dir);
		if (FVector2D::Distance(Here, Cam) > Radius)
		{
			if (!PlaceMover(M, Layer, Routes, bTrain)) continue;
		}

		for (int32 c = 0; c < CarsPerMover; ++c)
		{
			FVector2D P, D;
			RoutePoint(Routes[M.Route], M.S - c * (CarLengthM + 0.6) * M.Direction, P, D);
			D *= M.Direction;
			// Bus : file de gauche (1,8 m à gauche de l'axe de la chaussée).
			const FVector2D Side = bTrain ? FVector2D::ZeroVector : FVector2D(-D.Y, D.X) * 1.8;
			const FVector2D LonLat = SingaporeData::ToLonLat(P + Side);
			double Ground = 0.0;
			if (!Layer.TraceGroundHeight(LonLat, bTrain, Ground)) continue;
			const FVector Pos = Layer.ToUnreal(LonLat, Ground + (bTrain ? 0.4 : 0.17));
			const FVector Ahead = Layer.ToUnreal(SingaporeData::ToLonLat(P + Side + D * 5.0), Ground + (bTrain ? 0.4 : 0.17));
			const FVector Up = (Layer.ToUnreal(LonLat, Ground + 10.0) - Pos).GetSafeNormal();
			Xf.Add(FTransform(FRotationMatrix::MakeFromXZ(Ahead - Pos, Up).ToQuat(), Pos));
			Col.Add(M.Colour);
		}
	}

	if (Instances->GetInstanceCount() != Xf.Num())
	{
		Instances->ClearInstances();
		Instances->AddInstances(Xf, false, true);
	}
	else
	{
		Instances->BatchUpdateInstancesTransforms(0, Xf, true, true);
	}
	for (int32 i = 0; i < Col.Num(); ++i)
	{
		Instances->SetCustomDataValue(i, 0, Col[i].R, false);
		Instances->SetCustomDataValue(i, 1, Col[i].G, false);
		Instances->SetCustomDataValue(i, 2, Col[i].B, i == Col.Num() - 1);
	}
}

// ---------------------------------------------------------------------------
// Piétons (jalon 9) : CBD, Orchard, Chinatown, rayon 150 m, faible densité
// ---------------------------------------------------------------------------

void ASingaporeTraffic::UpdatePedestrians(float DeltaSeconds, const ASingaporeStreetLayer& Layer)
{
	PedestrianCheckTimer -= DeltaSeconds;
	if (PedestrianCheckTimer <= 0.0)
	{
		PedestrianCheckTimer = 2.0;
		const FString Area = Layer.GetWorldData()->AreaNameAt(Layer.GetCameraLonLat());
		static const TCHAR* Zones[] = {TEXT("Downtown Core"), TEXT("Orchard"), TEXT("Outram"), TEXT("Singapore River"), TEXT("Museum"), TEXT("Rochor"), TEXT("Marina South")};
		bPedestrianZone = false;
		for (const TCHAR* Zone : Zones)
		{
			bPedestrianZone |= Area.Contains(Zone);
		}
	}

	const FVector CamWorld = Layer.ToUnreal(Layer.GetCameraLonLat(), 0.0);
	const int32 Target = bPedestrianZone ? FMath::RoundToInt(MaxPedestrians * DensityScale) : 0;
	const TArray<TSharedPtr<FSingaporeLaneChunk>>& Chunks = Layer.GetLaneChunks();

	auto Spawn = [&](FWalker& W) -> bool
	{
		for (int32 Attempt = 0; Attempt < 20 && Chunks.Num(); ++Attempt)
		{
			const TSharedPtr<FSingaporeLaneChunk>& C = Chunks[Random.RandHelper(Chunks.Num())];
			if (C->Class == ESingaporeRoadClass::Motorway || C->Class == ESingaporeRoadClass::Link) continue;
			const double S = Random.FRandRange(0.0, C->Length());
			FVector P, D;
			C->Sample(S, P, D);
			if (FVector::Dist2D(P, CamWorld) > 15000.0) continue;
			W.Chunk = C;
			W.S = S;
			W.Direction = Random.FRand() < 0.5f ? 1 : -1;
			W.Side = Random.FRand() < 0.5f ? 1 : -1;
			W.Speed = Random.FRandRange(110.0, 150.0);
			W.Phase = Random.FRand() * 6.28f;
			return true;
		}
		return false;
	};

	while (Walkers.Num() < Target)
	{
		FWalker W;
		if (!Spawn(W)) break;
		Walkers.Add(W);
	}
	while (Walkers.Num() > Target) Walkers.Pop();

	TArray<FTransform> Xf;
	TArray<FLinearColor> Col;
	for (int32 i = 0; i < Walkers.Num(); ++i)
	{
		FWalker& W = Walkers[i];
		TSharedPtr<FSingaporeLaneChunk> C = W.Chunk.Pin();
		if (!C && !Spawn(W)) continue;
		C = W.Chunk.Pin();
		W.S += W.Speed * DeltaSeconds * W.Direction;
		if (W.S < 0.0 || W.S > C->Length()) W.Direction = -W.Direction;
		W.Phase += DeltaSeconds * 7.f;
		FVector P, D;
		C->Sample(W.S, P, D);
		if (FVector::Dist2D(P, CamWorld) > 18000.0) { Spawn(W); continue; }
		D *= W.Direction;
		const FVector Right = FVector::CrossProduct(C->Up, D).GetSafeNormal();
		const double Offset = (C->WidthM * 0.5 + 1.0) * 100.0 * W.Side;
		const FVector Pos = P + Right * Offset + C->Up * (15.0 + 3.0 * FMath::Abs(FMath::Sin(W.Phase)));
		Xf.Add(FTransform(FRotationMatrix::MakeFromXZ(D, C->Up).ToQuat(), Pos));
		const uint32 H = GetTypeHash(i * 2654435761u);
		Col.Add(FLinearColor::MakeFromHSV8(H & 0xFF, 60 + (H >> 8) % 120, 90 + (H >> 16) % 150));
	}
	if (PedestrianInstances->GetInstanceCount() != Xf.Num())
	{
		PedestrianInstances->ClearInstances();
		PedestrianInstances->AddInstances(Xf, false, true);
	}
	else
	{
		PedestrianInstances->BatchUpdateInstancesTransforms(0, Xf, true, true);
	}
	for (int32 i = 0; i < Col.Num(); ++i)
	{
		PedestrianInstances->SetCustomDataValue(i, 0, Col[i].R, false);
		PedestrianInstances->SetCustomDataValue(i, 1, Col[i].G, false);
		PedestrianInstances->SetCustomDataValue(i, 2, Col[i].B, i == Col.Num() - 1);
	}
}
