#include "SingaporeData.h"
#include "SingaporeRTX.h"

#include "Dom/JsonObject.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace SingaporeData
{
	FString DataDir()
	{
		static const FString Dir = []
		{
			const FString Candidates[] = {
				FPaths::Combine(FPaths::ProjectDir(), TEXT("Data")),                   // build packagée
				FPaths::Combine(FPaths::ProjectDir(), TEXT(".."), TEXT(".."), TEXT("data")), // dépôt
			};
			for (const FString& Candidate : Candidates)
			{
				FString Full = FPaths::ConvertRelativePathToFull(Candidate);
				if (FPaths::FileExists(FPaths::Combine(Full, TEXT("manifest.json"))))
				{
					return Full;
				}
			}
			return FString();
		}();
		return Dir;
	}

	bool IsAvailable() { return !DataDir().IsEmpty(); }
}

namespace
{
	TSharedPtr<FJsonValue> ReadJson(const FString& RelativePath)
	{
		const FString Path = FPaths::Combine(SingaporeData::DataDir(), RelativePath);
		FString Text;
		if (!FFileHelper::LoadFileToString(Text, *Path))
		{
			return nullptr;
		}
		TSharedPtr<FJsonValue> Value;
		const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Text);
		if (!FJsonSerializer::Deserialize(Reader, Value))
		{
			UE_LOG(LogSingapore, Warning, TEXT("Données : JSON illisible %s"), *Path);
			return nullptr;
		}
		return Value;
	}

	FVector2D Point(const TSharedPtr<FJsonValue>& V)
	{
		const TArray<TSharedPtr<FJsonValue>>& A = V->AsArray();
		return FVector2D(A[0]->AsNumber(), A[1]->AsNumber());
	}

	TArray<FVector2D> Points(const TSharedPtr<FJsonValue>& V)
	{
		TArray<FVector2D> Out;
		if (!V.IsValid() || V->Type != EJson::Array)
		{
			return Out;
		}
		const TArray<TSharedPtr<FJsonValue>>& A = V->AsArray();
		Out.Reserve(A.Num());
		for (const TSharedPtr<FJsonValue>& P : A)
		{
			Out.Add(Point(P));
		}
		return Out;
	}

	TArray<FSingaporeRing> Rings(const TSharedPtr<FJsonValue>& V)
	{
		TArray<FSingaporeRing> Out;
		if (V.IsValid() && V->Type == EJson::Array)
		{
			for (const TSharedPtr<FJsonValue>& R : V->AsArray())
			{
				Out.Add(Points(R));
			}
		}
		return Out;
	}

	FString Str(const TSharedPtr<FJsonObject>& O, const TCHAR* Field)
	{
		FString S;
		O->TryGetStringField(Field, S);
		return S;
	}

	double Num(const TSharedPtr<FJsonObject>& O, const TCHAR* Field, double Default = 0.0)
	{
		double D = Default;
		O->TryGetNumberField(Field, D);
		return D;
	}

	ESingaporeRoadClass RoadClass(const FString& H)
	{
		if (H == TEXT("motorway")) return ESingaporeRoadClass::Motorway;
		if (H == TEXT("trunk")) return ESingaporeRoadClass::Trunk;
		if (H == TEXT("primary")) return ESingaporeRoadClass::Primary;
		if (H == TEXT("secondary")) return ESingaporeRoadClass::Secondary;
		if (H == TEXT("tertiary")) return ESingaporeRoadClass::Tertiary;
		if (H.EndsWith(TEXT("_link"))) return ESingaporeRoadClass::Link;
		if (H == TEXT("service")) return ESingaporeRoadClass::Service;
		if (H == TEXT("footway") || H == TEXT("path") || H == TEXT("cycleway") || H == TEXT("steps") || H == TEXT("pedestrian"))
		{
			return ESingaporeRoadClass::Foot;
		}
		return ESingaporeRoadClass::Residential;
	}

	ESingaporeTreeKind TreeKind(const FString& K)
	{
		if (K == TEXT("rain")) return ESingaporeTreeKind::Rain;
		if (K == TEXT("angsana")) return ESingaporeTreeKind::Angsana;
		if (K == TEXT("tembusu")) return ESingaporeTreeKind::Tembusu;
		if (K == TEXT("palm")) return ESingaporeTreeKind::Palm;
		if (K == TEXT("conifer")) return ESingaporeTreeKind::Conifer;
		return ESingaporeTreeKind::Broad;
	}

	bool PointInRing(const FVector2D& P, const FSingaporeRing& Ring)
	{
		bool bInside = false;
		for (int32 i = 0, j = Ring.Num() - 1; i < Ring.Num(); j = i++)
		{
			const FVector2D& A = Ring[i];
			const FVector2D& B = Ring[j];
			if (((A.Y > P.Y) != (B.Y > P.Y)) && (P.X < (B.X - A.X) * (P.Y - A.Y) / (B.Y - A.Y) + A.X))
			{
				bInside = !bInside;
			}
		}
		return bInside;
	}
}

FLinearColor SingaporeParseColour(const FString& Hex, const FLinearColor& Default)
{
	if (Hex.StartsWith(TEXT("#")) && (Hex.Len() == 7 || Hex.Len() == 4))
	{
		return FLinearColor(FColor::FromHex(Hex));
	}
	return Default;
}

FString FSingaporeWorldData::AreaNameAt(const FVector2D& LonLat) const
{
	for (const FSingaporeArea& Area : Areas)
	{
		if (!Area.Bounds.IsInside(LonLat))
		{
			continue;
		}
		for (const TArray<FSingaporeRing>& Polygon : Area.Polygons)
		{
			if (Polygon.Num() > 0 && PointInRing(LonLat, Polygon[0]))
			{
				bool bInHole = false;
				for (int32 h = 1; h < Polygon.Num() && !bInHole; ++h)
				{
					bInHole = PointInRing(LonLat, Polygon[h]);
				}
				if (!bInHole)
				{
					return Area.Subzone.Equals(Area.PlanningArea, ESearchCase::IgnoreCase)
						? Area.PlanningArea
						: FString::Printf(TEXT("%s · %s"), *Area.Subzone, *Area.PlanningArea);
				}
			}
		}
	}
	return FString();
}

TSharedPtr<FSingaporeWorldData> FSingaporeWorldData::Load()
{
	if (!SingaporeData::IsAvailable())
	{
		UE_LOG(LogSingapore, Warning, TEXT("Données : dossier data/ introuvable (lancer data-pipeline : npm run all)"));
		return nullptr;
	}
	const double Start = FPlatformTime::Seconds();
	TSharedPtr<FSingaporeWorldData> Data = MakeShared<FSingaporeWorldData>();

	if (const TSharedPtr<FJsonValue> Manifest = ReadJson(TEXT("manifest.json")))
	{
		const TArray<TSharedPtr<FJsonValue>>* Cells = nullptr;
		if (Manifest->AsObject()->TryGetArrayField(TEXT("cells"), Cells))
		{
			for (const TSharedPtr<FJsonValue>& C : *Cells)
			{
				FString A, B;
				if (C->AsString().Split(TEXT("_"), &A, &B))
				{
					Data->CellKeys.Add(FIntPoint(FCString::Atoi(*A), FCString::Atoi(*B)));
				}
			}
		}
	}

	if (const TSharedPtr<FJsonValue> Roads = ReadJson(TEXT("roads.json")))
	{
		for (const TPair<FString, TSharedPtr<FJsonValue>>& Pair : Roads->AsObject()->Values)
		{
			const TSharedPtr<FJsonObject> O = Pair.Value->AsObject();
			FSingaporeRoad Road;
			Road.Id = FCString::Atoi64(*Pair.Key);
			Road.Highway = Str(O, TEXT("h"));
			Road.Class = RoadClass(Road.Highway);
			Road.Lanes = static_cast<int32>(Num(O, TEXT("lanes"), 2));
			Road.Oneway = static_cast<int32>(Num(O, TEXT("oneway")));
			Road.WidthM = static_cast<float>(Num(O, TEXT("w"), 6.8));
			Road.Sidewalks = static_cast<int32>(Num(O, TEXT("sw")));
			Road.bBridge = Num(O, TEXT("br")) > 0;
			Road.bTunnel = Num(O, TEXT("tu")) > 0;
			Road.Layer = static_cast<int32>(Num(O, TEXT("ly")));
			Road.Name = Str(O, TEXT("n"));
			Road.Points = Points(O->TryGetField(TEXT("p")));
			if (Road.Points.Num() >= 2)
			{
				Data->Roads.Add(Road.Id, MoveTemp(Road));
			}
		}
	}

	if (const TSharedPtr<FJsonValue> Water = ReadJson(TEXT("water.json")))
	{
		for (const TSharedPtr<FJsonValue>& V : Water->AsArray())
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FSingaporeWater W;
			W.Id = Str(O, TEXT("id"));
			W.Kind = Str(O, TEXT("kind"));
			W.Name = Str(O, TEXT("n"));
			W.Vertices = Points(O->TryGetField(TEXT("v")));
			const TArray<TSharedPtr<FJsonValue>>* Tris = nullptr;
			if (O->TryGetArrayField(TEXT("t"), Tris))
			{
				W.Triangles.Reserve(Tris->Num());
				for (const TSharedPtr<FJsonValue>& T : *Tris)
				{
					W.Triangles.Add(static_cast<int32>(T->AsNumber()));
				}
			}
			W.Clip = Rings(O->TryGetField(TEXT("clip")));
			if (W.Triangles.Num() >= 3)
			{
				Data->Water.Add(MoveTemp(W));
			}
		}
	}

	if (const TSharedPtr<FJsonValue> Coast = ReadJson(TEXT("coastline.json")))
	{
		Data->Coastline = Rings(Coast);
	}

	if (const TSharedPtr<FJsonValue> Areas = ReadJson(TEXT("areas.json")))
	{
		const TArray<TSharedPtr<FJsonValue>>* Subzones = nullptr;
		if (Areas->AsObject()->TryGetArrayField(TEXT("subzones"), Subzones))
		{
			for (const TSharedPtr<FJsonValue>& V : *Subzones)
			{
				const TSharedPtr<FJsonObject> O = V->AsObject();
				FSingaporeArea A;
				A.Subzone = Str(O, TEXT("sz"));
				A.PlanningArea = Str(O, TEXT("pa"));
				A.Region = Str(O, TEXT("rg"));
				A.Bounds.Init();
				const TArray<TSharedPtr<FJsonValue>>* Polys = nullptr;
				if (O->TryGetArrayField(TEXT("p"), Polys))
				{
					for (const TSharedPtr<FJsonValue>& P : *Polys)
					{
						TArray<FSingaporeRing> Poly = Rings(P);
						for (const FVector2D& Pt : Poly.Num() ? Poly[0] : FSingaporeRing())
						{
							A.Bounds += Pt;
						}
						A.Polygons.Add(MoveTemp(Poly));
					}
				}
				Data->Areas.Add(MoveTemp(A));
			}
		}
	}

	if (const TSharedPtr<FJsonValue> Mrt = ReadJson(TEXT("mrt.json")))
	{
		for (const TSharedPtr<FJsonValue>& V : Mrt->AsArray())
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FSingaporeRail R;
			R.Id = static_cast<int64>(Num(O, TEXT("id")));
			R.bElevated = Num(O, TEXT("el")) > 0;
			R.Line = Str(O, TEXT("n"));
			R.Ref = Str(O, TEXT("ref"));
			R.Colour = SingaporeParseColour(Str(O, TEXT("c")), R.Colour);
			R.Points = Points(O->TryGetField(TEXT("p")));
			Data->Rails.Add(MoveTemp(R));
		}
	}

	if (const TSharedPtr<FJsonValue> Bus = ReadJson(TEXT("bus.json")))
	{
		for (const TSharedPtr<FJsonValue>& V : Bus->AsArray())
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FSingaporeBusRoute B;
			B.Ref = Str(O, TEXT("ref"));
			B.Name = Str(O, TEXT("n"));
			B.Points = Points(O->TryGetField(TEXT("p")));
			const TArray<TSharedPtr<FJsonValue>>* Stops = nullptr;
			if (O->TryGetArrayField(TEXT("s"), Stops))
			{
				for (const TSharedPtr<FJsonValue>& S : *Stops)
				{
					B.Stops.Add(Point(S));
				}
			}
			if (B.Points.Num() >= 2)
			{
				Data->BusRoutes.Add(MoveTemp(B));
			}
		}
	}

	// Centre historique ; ancien fichier (Chinatown seul) en repli pour les données plus anciennes.
	TSharedPtr<FJsonValue> Buildings = ReadJson(TEXT("buildings-central.json"));
	if (!Buildings) Buildings = ReadJson(TEXT("buildings-chinatown.json"));
	if (Buildings)
	{
		for (const TSharedPtr<FJsonValue>& V : Buildings->AsArray())
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FSingaporeBuilding B;
			B.Id = static_cast<int64>(Num(O, TEXT("id")));
			B.Kind = Str(O, TEXT("b"));
			B.HeightM = static_cast<float>(Num(O, TEXT("h"), 3.2 * Num(O, TEXT("lv"), 3.0)));
			B.bShop = O->HasField(TEXT("shop"));
			B.Points = Points(O->TryGetField(TEXT("p")));
			if (B.Points.Num() >= 3)
			{
				Data->Buildings.Add(MoveTemp(B));
			}
		}
	}

	UE_LOG(LogSingapore, Display, TEXT("Données : %d voies, %d plans d'eau, %d sous-zones, %d voies ferrées, %d lignes de bus, %d cellules (%.1f s)"),
		Data->Roads.Num(), Data->Water.Num(), Data->Areas.Num(), Data->Rails.Num(), Data->BusRoutes.Num(),
		Data->CellKeys.Num(), FPlatformTime::Seconds() - Start);
	return Data;
}

TSharedPtr<FSingaporeCell> FSingaporeWorldData::LoadCell(const FIntPoint& Key)
{
	const TSharedPtr<FJsonValue> Json = ReadJson(FString::Printf(TEXT("cells/%d_%d.json"), Key.X, Key.Y));
	if (!Json)
	{
		return nullptr;
	}
	const TSharedPtr<FJsonObject> O = Json->AsObject();
	TSharedPtr<FSingaporeCell> Cell = MakeShared<FSingaporeCell>();
	Cell->Key = Key;

	const TArray<TSharedPtr<FJsonValue>>* Array = nullptr;
	if (O->TryGetArrayField(TEXT("roads"), Array))
	{
		for (const TSharedPtr<FJsonValue>& V : *Array)
		{
			Cell->RoadIds.Add(static_cast<int64>(V->AsNumber()));
		}
	}
	if (O->TryGetArrayField(TEXT("trees"), Array))
	{
		for (const TSharedPtr<FJsonValue>& V : *Array)
		{
			const TArray<TSharedPtr<FJsonValue>>& T = V->AsArray();
			if (T.Num() >= 5)
			{
				FSingaporeTree Tree;
				Tree.LonLat = FVector2D(T[0]->AsNumber(), T[1]->AsNumber());
				Tree.HeightM = static_cast<float>(T[2]->AsNumber());
				Tree.Kind = TreeKind(T[3]->AsString());
				Tree.CrownRadiusM = static_cast<float>(T[4]->AsNumber());
				Cell->Trees.Add(Tree);
			}
		}
	}
	if (O->TryGetArrayField(TEXT("nodes"), Array))
	{
		for (const TSharedPtr<FJsonValue>& V : *Array)
		{
			const TArray<TSharedPtr<FJsonValue>>& N = V->AsArray();
			if (N.Num() >= 3)
			{
				FSingaporeNode Node;
				Node.LonLat = FVector2D(N[0]->AsNumber(), N[1]->AsNumber());
				const FString K = N[2]->AsString();
				Node.Kind = K.Len() ? K[0] : TEXT('s');
				Node.Name = N.Num() > 3 ? N[3]->AsString() : FString();
				Cell->Nodes.Add(Node);
			}
		}
	}
	const TSharedPtr<FJsonObject>* Clip = nullptr;
	if (O->TryGetObjectField(TEXT("clip"), Clip))
	{
		Cell->ClipRoads = Rings((*Clip)->TryGetField(TEXT("roads")));
		Cell->ClipTrees = Rings((*Clip)->TryGetField(TEXT("trees")));
	}
	return Cell;
}
