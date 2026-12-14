#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "SingaporeData.h"
#include "SingaporeTraffic.generated.h"

class ASingaporeStreetLayer;
class UInstancedStaticMeshComponent;
class USpotLightComponent;
struct FSingaporeLaneChunk;

/**
 * Vie urbaine (SPEC §4d, jalons 7, 8 et 9) : voitures à gauche sur les voies construites par la
 * couche rue, bus à impériale sur les lignes OSM, rames de MRT sur les viaducs, piétons légers.
 * Modèles maison (SPEC §10 : pas de bus SBS ni de rame MRT gratuits ; City Sample exige Fab).
 */
UCLASS()
class SINGAPORERTX_API ASingaporeTraffic : public AActor
{
	GENERATED_BODY()

public:
	ASingaporeTraffic();
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(EditAnywhere, Category = "Traffic")
	int32 MaxCars = 420;

	UPROPERTY(EditAnywhere, Category = "Traffic")
	int32 MaxBuses = 14;

	UPROPERTY(EditAnywhere, Category = "Traffic")
	int32 MaxTrains = 6;

	/** Premier élément sacrifié si la VRAM ne suit pas (SPEC §4e). */
	UPROPERTY(EditAnywhere, Category = "Traffic")
	int32 MaxPedestrians = 90;

	UPROPERTY(EditAnywhere, Category = "Traffic")
	int32 MaxHeadlights = 16;

	/** Densité globale (menu pause) : 0 à 1. */
	void SetDensity(float Density) { DensityScale = FMath::Clamp(Density, 0.f, 1.f); }
	float GetDensity() const { return DensityScale; }

protected:
	virtual void BeginPlay() override;

private:
	struct FCar
	{
		TWeakPtr<FSingaporeLaneChunk> Chunk;
		double S = 0.0;          // cm le long du tronçon
		int32 Direction = 1;     // +1 dans le sens du tracé, -1 en sens inverse
		int32 Lane = 0;
		double Speed = 0.0;      // cm/s
		double TargetSpeed = 0.0;
		bool bTaxi = false;
		int32 Instance = INDEX_NONE;
		FVector Position = FVector::ZeroVector;
		FVector Forward = FVector::ForwardVector;
	};

	struct FRoute
	{
		TArray<FVector2D> Local;   // m
		TArray<double> Distance;   // m
		TArray<double> StopAt;     // abscisses des arrêts (m)
		FLinearColor Colour;
		bool bElevated = false;
	};

	struct FMover
	{
		int32 Route = INDEX_NONE;
		double S = 0.0;            // m
		int32 Direction = 1;
		double Speed = 0.0;        // m/s
		double Wait = 0.0;         // s d'arrêt restant
		int32 NextStop = 0;
		TArray<int32> Instances;
		FLinearColor Colour;
	};

	struct FWalker
	{
		TWeakPtr<FSingaporeLaneChunk> Chunk;
		double S = 0.0;
		int32 Direction = 1;
		int32 Side = 1;
		double Speed = 130.0;
		int32 Instance = INDEX_NONE;
		float Phase = 0.f;
	};

	UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> CarInstances;
	UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> TaxiInstances;
	UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> BusInstances;
	UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> TrainInstances;
	UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> PedestrianInstances;
	UPROPERTY(Transient) TArray<TObjectPtr<USpotLightComponent>> Headlights;

	TArray<FCar> Cars;
	TArray<FRoute> BusRoutes;
	TArray<FRoute> RailRoutes;
	TArray<FMover> Buses;
	TArray<FMover> Trains;
	TArray<FWalker> Walkers;
	TMultiMap<FIntPoint, TWeakPtr<FSingaporeLaneChunk>> Endpoints;
	int32 EndpointsVersion = -1;
	bool bRoutesReady = false;
	float DensityScale = 1.f;
	double PedestrianCheckTimer = 0.0;
	bool bPedestrianZone = false;
	FRandomStream Random;

	ASingaporeStreetLayer* Street() const;
	void PrepareRoutes(const FSingaporeWorldData& Data);
	void RebuildEndpoints(const ASingaporeStreetLayer& Layer);

	void UpdateCars(float DeltaSeconds, const ASingaporeStreetLayer& Layer);
	bool SpawnCar(FCar& Car, const ASingaporeStreetLayer& Layer);
	bool ContinueCar(FCar& Car);
	FTransform CarTransform(const FCar& Car) const;

	void UpdateMovers(float DeltaSeconds, const ASingaporeStreetLayer& Layer, TArray<FMover>& Movers, TArray<FRoute>& Routes,
		UInstancedStaticMeshComponent* Instances, int32 MaxCount, int32 CarsPerMover, double CarLengthM, bool bTrain);
	bool PlaceMover(FMover& Mover, const ASingaporeStreetLayer& Layer, TArray<FRoute>& Routes, bool bTrain);
	bool RoutePoint(const FRoute& Route, double S, FVector2D& OutLocal, FVector2D& OutDir) const;

	void UpdatePedestrians(float DeltaSeconds, const ASingaporeStreetLayer& Layer);
	void UpdateHeadlights(const ASingaporeStreetLayer& Layer);
};
