#pragma once

#include "CoreMinimal.h"
#include "SingaporeData.h"

class UStaticMesh;
class UMaterialInterface;
class UMaterialInstanceDynamic;
class UProceduralMeshComponent;

/** Géométrie simple construite en code (aucun modèle dérivé des tuiles, SPEC §2). */
struct FSingaporeMeshData
{
	struct FSection
	{
		TArray<int32> Indices;
	};

	TArray<FVector3f> Positions;
	TArray<FVector3f> Normals;
	TArray<FVector2f> UV0;
	TArray<FVector2f> UV1;
	TArray<FColor> Colors;
	TArray<FSection> Sections;

	FSection& Section(int32 Index)
	{
		if (Sections.Num() <= Index) Sections.SetNum(Index + 1);
		return Sections[Index];
	}

	int32 AddVertex(const FVector3f& P, const FVector3f& N, const FVector2f& UV = FVector2f::ZeroVector,
		const FVector2f& UVb = FVector2f::ZeroVector, FColor Color = FColor::White);
	void AddTriangle(int32 Section, int32 A, int32 B, int32 C);
	void AddQuad(int32 Section, int32 A, int32 B, int32 C, int32 D) { AddTriangle(Section, A, B, C); AddTriangle(Section, A, C, D); }

	/** Boîte orientée (centre, demi-tailles, rotation). */
	void AddBox(int32 Section, const FVector3f& Center, const FVector3f& HalfSize, const FQuat4f& Rotation = FQuat4f::Identity, FColor Color = FColor::White);
	/** Tronc de cône vertical (ou orienté de A vers B). */
	void AddCylinder(int32 Section, const FVector3f& A, const FVector3f& B, float RadiusA, float RadiusB, int32 Segments = 8, bool bCaps = true);
	/** Sphère déformée par un bruit stable (feuillage). */
	void AddBlob(int32 Section, const FVector3f& Center, const FVector3f& Radii, int32 Rings, int32 Segments, float Noise, uint32 Seed, FColor Color = FColor::White);
	/** Disque horizontal. */
	void AddDisc(int32 Section, const FVector3f& Center, float Radius, int32 Segments = 12);

	UStaticMesh* BuildStaticMesh(UObject* Outer, FName Name, const TArray<UMaterialInterface*>& Materials) const;
	void ApplyTo(UProceduralMeshComponent* Component, const TArray<UMaterialInterface*>& Materials, bool bCollision) const;
};

/**
 * Bibliothèque des modèles et matériaux de la couche rue (créés une fois au début de la partie).
 * Les matériaux viennent de /Game/Singapore/Materials (Scripts/build_street_materials.py).
 */
class FSingaporeAssets : public FGCObject
{
public:
	static FSingaporeAssets& Get();

	void Initialize(UObject* Outer);
	bool IsReady() const { return bReady; }

	UStaticMesh* Tree(ESingaporeTreeKind Kind) const { return Trees[static_cast<int32>(Kind)]; }
	/** Taille du modèle d'arbre : hauteur et rayon de couronne en m (pour l'échelle des instances). */
	static FVector2f TreeModelSize(ESingaporeTreeKind Kind);

	UStaticMesh* GroundPatch = nullptr;
	UStaticMesh* StreetLamp = nullptr;
	UStaticMesh* TrafficLight = nullptr;
	UStaticMesh* Car = nullptr;
	UStaticMesh* Taxi = nullptr;
	UStaticMesh* Bus = nullptr;
	UStaticMesh* TrainCar = nullptr;
	UStaticMesh* Pedestrian = nullptr;
	/** Cubes unité (1 m) des rez-de-chaussée : devanture éclairée et pilier enduit. */
	UStaticMesh* ShopBox = nullptr;
	UStaticMesh* PillarBox = nullptr;

	UMaterialInterface* Asphalt = nullptr;
	UMaterialInterface* Sidewalk = nullptr;
	UMaterialInterface* Curb = nullptr;
	UMaterialInterface* Water = nullptr;
	UMaterialInterface* Grass = nullptr;
	UMaterialInterface* Leaves = nullptr;
	UMaterialInterface* Bark = nullptr;
	UMaterialInterface* Metal = nullptr;
	UMaterialInterface* Glass = nullptr;
	UMaterialInterface* Paint = nullptr;
	UMaterialInterface* Tire = nullptr;

	/** Matériaux émissifs partagés, dont l'intensité suit la nuit (SetGlow). */
	UMaterialInstanceDynamic* LampGlow = nullptr;
	UMaterialInstanceDynamic* WindowGlow = nullptr;
	UMaterialInstanceDynamic* HeadLight = nullptr;
	UMaterialInstanceDynamic* TailLight = nullptr;
	UMaterialInstanceDynamic* SignalGlow = nullptr;
	UMaterialInstanceDynamic* Shopfront = nullptr;
	/** Bâtiments générés : façade à fenêtres (paramètre Night), tuiles de toit, toit plat. */
	UMaterialInstanceDynamic* Facade = nullptr;
	UMaterialInterface* RoofTiles = nullptr;
	UMaterialInterface* RoofFlat = nullptr;

	void SetNight(float NightFactor);

	virtual void AddReferencedObjects(FReferenceCollector& Collector) override;
	virtual FString GetReferencerName() const override { return TEXT("FSingaporeAssets"); }

private:
	bool bReady = false;
	UStaticMesh* Trees[static_cast<int32>(ESingaporeTreeKind::Count)] = {};
	TArray<TObjectPtr<UObject>> Owned;

	UMaterialInterface* LoadMaterial(const TCHAR* Name);
	UMaterialInstanceDynamic* MakeGlow(UObject* Outer, const FLinearColor& Color);
};
