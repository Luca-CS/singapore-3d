#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "SingaporeData.h"
#include "SingaporeStreetLayer.generated.h"

class ACesium3DTileset;
class ACesiumCartographicPolygon;
class ACesiumGeoreference;
class UCesiumPolygonRasterOverlay;
class UHierarchicalInstancedStaticMeshComponent;
class UProceduralMeshComponent;
class USpotLightComponent;

/** Tronçon de voie construit (centre de chaussée posé sur les tuiles), utilisé par le trafic. */
struct FSingaporeLaneChunk
{
	int64 RoadId = 0;
	FIntPoint Cell;
	TArray<FVector> Points;      // coordonnées Unreal (cm), surface de la chaussée
	TArray<double> Distance;     // abscisse curviligne (cm)
	int32 Lanes = 2;
	int32 Oneway = 0;
	float WidthM = 6.8f;
	ESingaporeRoadClass Class = ESingaporeRoadClass::Residential;
	FVector Up = FVector::UpVector;

	double Length() const { return Distance.Num() ? Distance.Last() : 0.0; }
	/** Position et direction à l'abscisse S (cm). */
	void Sample(double S, FVector& OutPosition, FVector& OutDirection) const;
};

/**
 * Couche rue (SPEC §4b, jalons 5, 5b et 6) : cellules de 250 m chargées dans un rayon de 500 m
 * autour de la caméra, construites depuis data/ (OSM, Trees.sg) et posées sur les tuiles par
 * traçage de rayon. Découpe les tuiles sous les objets construits (clipping, §4f).
 */
UCLASS()
class SINGAPORERTX_API ASingaporeStreetLayer : public AActor
{
	GENERATED_BODY()

public:
	ASingaporeStreetLayer();

	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

	static ASingaporeStreetLayer* Find(const UObject* WorldContext);

	const FSingaporeWorldData* GetWorldData() const { return WorldData.Get(); }
	TSharedPtr<FSingaporeWorldData> GetWorldDataShared() const { return WorldData; }

	/** Tronçons de voies carrossables actuellement construits. */
	const TArray<TSharedPtr<FSingaporeLaneChunk>>& GetLaneChunks() const { return LaneChunks; }
	int32 GetLaneChunksVersion() const { return LaneChunksVersion; }

	/** Position caméra en lon/lat (mise à jour à chaque tick). */
	FVector2D GetCameraLonLat() const { return CameraLonLat; }

	/** Hauteur ellipsoïdale du sol (m) sous un point, par traçage ; false si aucune tuile n'est chargée là. */
	bool TraceGroundHeight(const FVector2D& LonLat, bool bFromAbove, double& OutHeightM) const;

	/** Conversion rapide lon/lat/hauteur → Unreal. */
	FVector ToUnreal(const FVector2D& LonLat, double HeightM) const;

	/** Rayon de la fenêtre de cellules construites et découpées autour de son centre (m). */
	UPROPERTY(EditAnywhere, Category = "Street")
	double RadiusM = 650.0;

	/**
	 * Déplacement de la caméra (m) qui recentre la fenêtre. La découpe n'est recalculée qu'une fois
	 * par recentrage, toutes cellules construites : chaque Refresh() de la superposition Cesium
	 * rend toutes les tuiles visibles provisoirement inaffichables (docs/BUGS.md, groupe B).
	 */
	UPROPERTY(EditAnywhere, Category = "Street")
	double WindowStepM = 300.0;

	UPROPERTY(EditAnywhere, Category = "Street")
	double LampLightRadiusM = 260.0;

	UPROPERTY(EditAnywhere, Category = "Street")
	double WaterRadiusM = 4000.0;

	/** Rayon des rez-de-chaussée procéduraux autour de la caméra (m). */
	UPROPERTY(EditAnywhere, Category = "Street")
	double ShopfrontRadiusM = 450.0;

	/** Interrupteur du clipping (touche C, via ASingaporeEnvironment). */
	void SetClippingEnabled(bool bEnabled);

	int32 NumBuiltCells() const { return Cells.Num(); }

	/** Données en chargement, cellules en attente ou clipping à rafraîchir. */
	bool IsBusy() const { return IsStreamingBusy() || bShopsPending; }

protected:
	virtual void BeginPlay() override;

private:
	struct FBuiltCell
	{
		FIntPoint Key;
		TArray<TObjectPtr<UActorComponent>> Components;
		TArray<TObjectPtr<USpotLightComponent>> LampLights;
		TArray<TObjectPtr<ACesiumCartographicPolygon>> ClipPolygons;
		FVector Center = FVector::ZeroVector;
	};

	struct FBuiltWater
	{
		int32 Index = 0;
		TObjectPtr<UProceduralMeshComponent> Mesh;
		TArray<TObjectPtr<ACesiumCartographicPolygon>> ClipPolygons;
	};

	TSharedPtr<FSingaporeWorldData> WorldData;
	TFuture<TSharedPtr<FSingaporeWorldData>> WorldDataFuture;
	/** Emprises OSM par case de 50 m (repère local), pour savoir si un point est sous un toit. */
	TMap<FIntPoint, TArray<int32>> BuildingGrid;
	bool bBuildingGridReady = false;
	bool IsUnderBuilding(const FVector2D& LonLat);
	bool bLoadingWorld = false;

	TMap<FIntPoint, FBuiltCell> Cells;
	TMap<FIntPoint, TFuture<TSharedPtr<FSingaporeCell>>> PendingCells;
	TMap<int32, FBuiltWater> BuiltWater;
	TSet<int32> FailedWater;
	/** Essais ratés (sol introuvable) : au-delà de 12, abandon jusqu'au prochain recentrage, pour
	 *  qu'un plan d'eau posé en retard ne relance pas une découpe globale (docs/BUGS.md groupe B). */
	TMap<int32, int32> WaterAttempts;

	TArray<TSharedPtr<FSingaporeLaneChunk>> LaneChunks;
	int32 LaneChunksVersion = 0;

	UPROPERTY(Transient)
	TObjectPtr<UCesiumPolygonRasterOverlay> ClipOverlay;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UObject>> KeepAlive;

	bool bClippingEnabled = true;
	bool bClipDirty = false;
	bool bWantsMoreCells = false;
	double ClipRefreshTimer = 0.0;
	double WaterTimer = 0.0;
	FVector2D CameraLonLat = FVector2D::ZeroVector;
	FVector CameraLocation = FVector::ZeroVector;

	ACesiumGeoreference* Georeference() const;
	ACesium3DTileset* Tileset() const;

	void UpdateCamera();
	void StreamCells();
	void BuildCell(const FSingaporeCell& Cell);
	void DestroyCell(FBuiltCell& Cell);
	void BuildRoads(const FSingaporeCell& Cell, FBuiltCell& Built);
	void BuildTrees(const FSingaporeCell& Cell, FBuiltCell& Built);
	void BuildNodes(const FSingaporeCell& Cell, FBuiltCell& Built);
	void BuildClipping(const FSingaporeCell& Cell, FBuiltCell& Built);
	void UpdateWater();
	bool BuildWater(int32 Index);
	void UpdateLights();
	/** Rez-de-chaussée procéduraux de Chinatown (jalon 4b) : devantures, enseignes, piliers. */
	void UpdateShopfronts();
	void BuildShopfronts(const FVector2D& CentreLocal, int32 Begin, int32 End);
	TArray<TObjectPtr<UActorComponent>> ShopComponents;
	/** Bâtiments générés à la place des bâtiments bas des tuiles (SingaporeBuildings.cpp). */
	void BuildReplacementBuildings(const FVector2D& CentreLocal, int32 Begin, int32 End, bool bFinish);
	static bool IsReplacedBuilding(const FSingaporeBuilding& B);
	TArray<TObjectPtr<ACesiumCartographicPolygon>> BuildingClips;
	/** Reconstruction étalée sur plusieurs images (3 ms au plus par image) : 450 ms d'un bloc
	 *  faisaient un à-coup à chaque recentrage. L'ancien jeu reste affiché jusqu'à l'échange. */
	bool bRebuilding = false;
	FVector2D RebuildCentre = FVector2D::ZeroVector;
	int32 RebuildIndex = 0;
	double RebuildMs = 0.0;
	int32 RebuildBays = 0;
	int32 RebuildBuildings = 0;
	TArray<TObjectPtr<UActorComponent>> NextShopComponents;
	TArray<TObjectPtr<ACesiumCartographicPolygon>> NextBuildingClips;
	UHierarchicalInstancedStaticMeshComponent* NextShops = nullptr;
	UHierarchicalInstancedStaticMeshComponent* NextPillars = nullptr;
	TSharedPtr<struct FSingaporeMeshData> RebuildMesh; // partagé : type incomplet ici
	void StepRebuild();
	static void SetComponentsVisible(std::initializer_list<UActorComponent*> Components, bool bVisible);
	/** Sol de secours sous les tuiles (bouche les trous de découpe sur tuiles grossières). */
	void BuildUnderlay(const FSingaporeCell& Cell, FBuiltCell& Built);
	bool bShopsHidden = false;
	void SetShopsVisible(bool bVisible);
	FVector2D ShopCentreLocal = FVector2D(1e9, 1e9);
	bool bShopsPending = false;
	bool IsStreamingBusy() const { return bLoadingWorld || PendingCells.Num() > 0 || bClipDirty || bWantsMoreCells || bWantsMoreWater || HiddenCells.Num() > 0 || bShopsHidden; }
	bool bWantsMoreWater = true; // vrai tant qu'un passage complet sur les plans d'eau n'a pas eu lieu
	FVector2D WindowCentre = FVector2D(1e12, 1e12);
	/** Cellules construites mais cachées tant que leur découpe n'est pas appliquée aux tuiles. */
	TSet<FIntPoint> HiddenCells;
	double RevealTimer = -1.0;
	void SetCellVisible(FBuiltCell& Cell, bool bVisible);
	void RevealCells();
	void RefreshClipping();

	ACesiumCartographicPolygon* SpawnClipPolygon(const FSingaporeRing& Ring);
	UHierarchicalInstancedStaticMeshComponent* MakeInstances(UStaticMesh* Mesh, bool bShadows, int32 CustomFloats = 0);

	/** Cache des hauteurs de sol tracées (grille de 1 m, en m ellipsoïdaux). */
	mutable TMap<FIntPoint, float> GroundCache;
	mutable TMap<FIntPoint, float> DeckCache;
};
