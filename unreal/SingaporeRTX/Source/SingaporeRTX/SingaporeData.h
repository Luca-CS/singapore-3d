#pragma once

#include "CoreMinimal.h"

/**
 * Données ouvertes précalculées par data-pipeline (SPEC §5), lues depuis data/ :
 *  - en développement : <repo>/data ;
 *  - dans une build packagée : <build>/SingaporeRTX/Data (copié par tools/package.ps1).
 * Coordonnées en degrés (lon, lat), longueurs en mètres. Rien n'est dérivé des tuiles Google.
 */
namespace SingaporeData
{
	/** Origine du repère local, identique à data-pipeline/lib/geo.mjs et à la géoréférence. */
	constexpr double OriginLon = 103.8510;
	constexpr double OriginLat = 1.2840;
	constexpr double CellSizeM = 250.0;
	constexpr double MetersPerDegLat = 110574.0;
	const double MetersPerDegLon = 111320.0 * FMath::Cos(FMath::DegreesToRadians(OriginLat));

	inline FVector2D ToLocal(const FVector2D& LonLat)
	{
		return FVector2D((LonLat.X - OriginLon) * MetersPerDegLon, (LonLat.Y - OriginLat) * MetersPerDegLat);
	}
	inline FVector2D ToLonLat(const FVector2D& Local)
	{
		return FVector2D(OriginLon + Local.X / MetersPerDegLon, OriginLat + Local.Y / MetersPerDegLat);
	}
	inline FIntPoint CellOf(const FVector2D& LonLat)
	{
		const FVector2D L = ToLocal(LonLat);
		return FIntPoint(FMath::FloorToInt(L.X / CellSizeM), FMath::FloorToInt(L.Y / CellSizeM));
	}

	/** Dossier data/, ou chaîne vide s'il n'existe pas. */
	FString DataDir();
	bool IsAvailable();
}

enum class ESingaporeRoadClass : uint8
{
	Motorway, Trunk, Primary, Secondary, Tertiary, Residential, Service, Link, Foot
};

struct FSingaporeRoad
{
	int64 Id = 0;
	FString Highway;
	ESingaporeRoadClass Class = ESingaporeRoadClass::Residential;
	int32 Lanes = 2;
	int32 Oneway = 0;       // 1 : sens du tracé, -1 : sens inverse, 0 : double sens
	float WidthM = 6.8f;    // chaussée
	int32 Sidewalks = 2;    // 0, 1 ou 2 trottoirs
	bool bBridge = false;
	bool bTunnel = false;
	int32 Layer = 0;
	FString Name;
	TArray<FVector2D> Points; // lon, lat

	bool IsDrivable() const { return Class != ESingaporeRoadClass::Foot; }
};

enum class ESingaporeTreeKind : uint8 { Broad, Rain, Angsana, Tembusu, Palm, Conifer, Count };

struct FSingaporeTree
{
	FVector2D LonLat;
	float HeightM = 8.f;
	float CrownRadiusM = 3.f;
	ESingaporeTreeKind Kind = ESingaporeTreeKind::Broad;
};

struct FSingaporeNode
{
	FVector2D LonLat;
	TCHAR Kind = 's';   // s feux, x passage piéton, b arrêt de bus, l lampadaire
	FString Name;
};

/** Anneau fermé (lon, lat). Les trous sont déjà raccordés à l'anneau extérieur (pipeline). */
using FSingaporeRing = TArray<FVector2D>;

struct FSingaporeCell
{
	FIntPoint Key;
	TArray<int64> RoadIds;
	TArray<FSingaporeTree> Trees;
	TArray<FSingaporeNode> Nodes;
	TArray<FSingaporeRing> ClipRoads;
	TArray<FSingaporeRing> ClipTrees;
};

struct FSingaporeWater
{
	FString Id;
	FString Kind;
	FString Name;
	TArray<FVector2D> Vertices;  // lon, lat
	TArray<int32> Triangles;     // triangulé par le pipeline (earcut)
	TArray<FSingaporeRing> Clip; // anneaux pour le clipping
};

struct FSingaporeArea
{
	FString Subzone;
	FString PlanningArea;
	FString Region;
	TArray<TArray<FSingaporeRing>> Polygons; // polygones : anneau extérieur puis trous
	FBox2D Bounds;
};

struct FSingaporeRail
{
	int64 Id = 0;
	bool bElevated = false;
	FString Line;
	FString Ref;
	FLinearColor Colour = FLinearColor(0.6f, 0.6f, 0.6f);
	TArray<FVector2D> Points;
};

/** Emprise de bâtiment OSM (prototype des rez-de-chaussée de Chinatown, jalon 4b). */
struct FSingaporeBuilding
{
	int64 Id = 0;
	FString Kind;
	float HeightM = 0.f;
	bool bShop = false;
	TArray<FVector2D> Points;
};

struct FSingaporeBusRoute
{
	FString Ref;
	FString Name;
	TArray<FVector2D> Points;
	TArray<FVector2D> Stops;
};

/** Jeux globaux, chargés une fois (en tâche de fond) au début de la partie. */
struct FSingaporeWorldData
{
	TMap<int64, FSingaporeRoad> Roads;
	TArray<FSingaporeWater> Water;
	TArray<FSingaporeRing> Coastline;
	TArray<FSingaporeArea> Areas;
	TArray<FSingaporeRail> Rails;
	TArray<FSingaporeBusRoute> BusRoutes;
	TArray<FSingaporeBuilding> Buildings;
	TSet<FIntPoint> CellKeys;

	/** Sous-zone · planning area au point donné, ou chaîne vide. */
	FString AreaNameAt(const FVector2D& LonLat) const;

	static TSharedPtr<FSingaporeWorldData> Load();
	static TSharedPtr<FSingaporeCell> LoadCell(const FIntPoint& Key);
};

FLinearColor SingaporeParseColour(const FString& Hex, const FLinearColor& Default);
