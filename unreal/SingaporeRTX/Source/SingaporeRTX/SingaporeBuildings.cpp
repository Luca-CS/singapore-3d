// Bâtiments générés (prototype Chinatown) : remplacent les bâtiments bas des tuiles Google.
//
// Les formes des tuiles sont bruitées (« blobs »), mais on n'a pas le droit de les analyser ni de
// les régulariser (SPEC §2). On fait donc l'inverse : on masque la tuile sur l'emprise OSM du
// bâtiment (découpe autorisée, zone issue de l'open data) et on construit à la place un volume
// propre depuis l'open data seul — emprise et hauteur OSM, toit à deux pans ou plat, façade à
// fenêtres procédurales. Rien n'est lu dans les tuiles, sauf la hauteur du sol par traçage au
// moment de poser le bâtiment, comme pour les routes.

#include "SingaporeStreetLayer.h"
#include "SingaporeMeshes.h"
#include "SingaporeRTX.h"

#include "CesiumCartographicPolygon.h"
#include "CesiumGeoreference.h"
#include "Engine/World.h"
#include "ProceduralMeshComponent.h"
#include "Algo/Reverse.h"

namespace
{
	uint32 Hash32(uint64 V)
	{
		V ^= V >> 33; V *= 0xff51afd7ed558ccdULL; V ^= V >> 33; V *= 0xc4ceb3fe1a85ec53ULL; V ^= V >> 33;
		return static_cast<uint32>(V);
	}

	double SignedArea(const TArray<FVector2D>& L)
	{
		double A = 0.0;
		for (int32 i = 0, j = L.Num() - 1; i < L.Num(); j = i++)
		{
			A += L[j].X * L[i].Y - L[i].X * L[j].Y;
		}
		return A * 0.5;
	}

	/** Triangulation par oreilles d'un polygone simple orienté dans le sens direct. */
	bool Triangulate(const TArray<FVector2D>& P, TArray<int32>& Out)
	{
		TArray<int32> Idx;
		for (int32 i = 0; i < P.Num(); ++i) Idx.Add(i);
		auto Cross = [](const FVector2D& A, const FVector2D& B, const FVector2D& C)
		{
			return (B.X - A.X) * (C.Y - A.Y) - (B.Y - A.Y) * (C.X - A.X);
		};
		int32 Guard = 0;
		while (Idx.Num() > 3 && Guard++ < 10000)
		{
			bool bCut = false;
			for (int32 k = 0; k < Idx.Num(); ++k)
			{
				const int32 a = Idx[(k + Idx.Num() - 1) % Idx.Num()], b = Idx[k], c = Idx[(k + 1) % Idx.Num()];
				if (Cross(P[a], P[b], P[c]) <= 1e-9)
				{
					continue; // sommet rentrant
				}
				bool bInside = false;
				for (const int32 o : Idx)
				{
					if (o == a || o == b || o == c) continue;
					if (Cross(P[a], P[b], P[o]) >= 0 && Cross(P[b], P[c], P[o]) >= 0 && Cross(P[c], P[a], P[o]) >= 0)
					{
						bInside = true;
						break;
					}
				}
				if (bInside) continue;
				Out.Append({a, b, c});
				Idx.RemoveAt(k);
				bCut = true;
				break;
			}
			if (!bCut) return false;
		}
		if (Idx.Num() == 3) Out.Append({Idx[0], Idx[1], Idx[2]});
		return true;
	}

	/** Rectangle d'aire minimale (axes candidats = directions des arêtes). */
	struct FObb
	{
		FVector2D Centre, AxisL, AxisS;
		double HalfL = 0.0, HalfS = 0.0;
	};

	FObb MinAreaRect(const TArray<FVector2D>& L)
	{
		FObb Best;
		double BestArea = TNumericLimits<double>::Max();
		for (int32 i = 0; i < L.Num(); ++i)
		{
			const FVector2D E = L[(i + 1) % L.Num()] - L[i];
			if (E.SizeSquared() < 1e-6) continue;
			const FVector2D U = E.GetSafeNormal(), V(-U.Y, U.X);
			double MinU = 1e18, MaxU = -1e18, MinV = 1e18, MaxV = -1e18;
			for (const FVector2D& P : L)
			{
				MinU = FMath::Min(MinU, FVector2D::DotProduct(P, U)); MaxU = FMath::Max(MaxU, FVector2D::DotProduct(P, U));
				MinV = FMath::Min(MinV, FVector2D::DotProduct(P, V)); MaxV = FMath::Max(MaxV, FVector2D::DotProduct(P, V));
			}
			const double Area = (MaxU - MinU) * (MaxV - MinV);
			if (Area < BestArea)
			{
				BestArea = Area;
				const FVector2D C = U * ((MinU + MaxU) * 0.5) + V * ((MinV + MaxV) * 0.5);
				const bool bUlong = (MaxU - MinU) >= (MaxV - MinV);
				Best.Centre = C;
				Best.AxisL = bUlong ? U : V;
				Best.AxisS = bUlong ? V : U;
				Best.HalfL = (bUlong ? (MaxU - MinU) : (MaxV - MinV)) * 0.5;
				Best.HalfS = (bUlong ? (MaxV - MinV) : (MaxU - MinU)) * 0.5;
			}
		}
		return Best;
	}

	/** Décalage vers l'extérieur (polygone direct), onglets bornés. */
	TArray<FVector2D> OffsetOutward(const TArray<FVector2D>& L, double D)
	{
		TArray<FVector2D> Out;
		const int32 N = L.Num();
		for (int32 i = 0; i < N; ++i)
		{
			const FVector2D Prev = (L[i] - L[(i + N - 1) % N]).GetSafeNormal();
			const FVector2D Next = (L[(i + 1) % N] - L[i]).GetSafeNormal();
			const FVector2D N0(Prev.Y, -Prev.X), N1(Next.Y, -Next.X); // normales extérieures (sens direct)
			FVector2D Bis = (N0 + N1);
			const double Len = Bis.Size();
			Bis = Len > 1e-6 ? Bis / Len : N1;
			const double Cos = FMath::Max(FVector2D::DotProduct(Bis, N1), 0.35);
			Out.Add(L[i] + Bis * (D / Cos));
		}
		return Out;
	}

	// Enduits pastel des shophouses (albédo linéaire modéré : la scène est éclairée deux fois).
	const FColor Palette[] = {
		FColor(178, 168, 140), FColor(185, 160, 105), FColor(130, 165, 140), FColor(125, 150, 170),
		FColor(180, 135, 130), FColor(180, 180, 172), FColor(165, 120, 80), FColor(150, 170, 120)};

	constexpr TCHAR const* SkipKinds[] = {TEXT("roof"), TEXT("construction"), TEXT("train_station"), TEXT("pavilion"),
		TEXT("temple"), TEXT("church"), TEXT("service"), TEXT("toilets")};
}

bool ASingaporeStreetLayer::IsReplacedBuilding(const FSingaporeBuilding& B)
{
	for (const TCHAR* Kind : SkipKinds)
	{
		if (B.Kind == Kind) return false;
	}
	// Bâti bas seulement : les tours gardent la photo des tuiles, plus fidèle qu'un volume générique.
	return B.HeightM >= 3.f && B.HeightM <= 24.f;
}

void ASingaporeStreetLayer::BuildReplacementBuildings(const FVector2D& CentreLocal)
{
	for (ACesiumCartographicPolygon* Polygon : BuildingClips)
	{
		if (Polygon) Polygon->Destroy();
	}
	BuildingClips.Reset();

	static const bool bEnabled = !FParse::Param(FCommandLine::Get(), TEXT("NoRebuild"));
	const ACesiumGeoreference* Geo = Georeference();
	FSingaporeAssets& Assets = FSingaporeAssets::Get();
	if (!bEnabled || !Geo || !Assets.Facade)
	{
		return;
	}
	const double Start = FPlatformTime::Seconds();
	const FVector ActorLoc = GetActorLocation();
	auto ToW = [&](const FVector2D& Local, double H)
	{
		const FVector2D LL = SingaporeData::ToLonLat(Local);
		return FVector3f(Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(LL.X, LL.Y, H)) - ActorLoc);
	};
	const FVector3f Up = (ToW(CentreLocal, 1.0) - ToW(CentreLocal, 0.0)).GetSafeNormal();

	enum { SFacade = 0, SRoofTiles = 1, SRoofFlat = 2 };
	FSingaporeMeshData Mesh;
	// Enroulement robuste : l'ordre des sommets est choisi d'après la normale voulue.
	auto Tri = [&](int32 Section, int32 a, int32 b, int32 c, const FVector3f& Nrm)
	{
		const FVector3f X = FVector3f::CrossProduct(Mesh.Positions[b] - Mesh.Positions[a], Mesh.Positions[c] - Mesh.Positions[a]);
		if (FVector3f::DotProduct(X, Nrm) >= 0.f) Mesh.AddTriangle(Section, a, b, c); else Mesh.AddTriangle(Section, a, c, b);
	};

	int32 Count = 0;
	for (const FSingaporeBuilding& B : WorldData->Buildings)
	{
		if (!IsReplacedBuilding(B))
		{
			continue;
		}
		if (B.Points.Num() < 3 || FVector2D::Distance(SingaporeData::ToLocal(B.Points[0]), CentreLocal) > ShopfrontRadiusM + 50.0)
		{
			continue; // rejet rapide : 9 000 emprises dans le centre historique
		}
		TArray<FVector2D> L;
		for (const FVector2D& P : B.Points) L.Add(SingaporeData::ToLocal(P));
		if (L.Num() > 3 && L[0].Equals(L.Last(), 0.01)) L.Pop();
		if (L.Num() < 3 || FVector2D::Distance(L[0], CentreLocal) > ShopfrontRadiusM)
		{
			continue;
		}
		double Area = SignedArea(L);
		if (Area < 0.0)
		{
			Algo::Reverse(L);
			Area = -Area;
		}
		if (Area < 12.0 || Area > 5000.0)
		{
			continue;
		}

		// Sol : le plus bas des sondes posées 1,5 m devant chaque sommet (rue ou trottoir).
		const TArray<FVector2D> Around = OffsetOutward(L, 1.5);
		double Ground = 1e9;
		for (const FVector2D& P : Around)
		{
			double H = 0.0;
			if (TraceGroundHeight(SingaporeData::ToLonLat(P), false, H)) Ground = FMath::Min(Ground, H);
		}
		if (Ground > 1e8)
		{
			continue;
		}

		const FObb Obb = MinAreaRect(L);
		// Repère du toit : AxisL = faîtage, AxisS = portée. Une shophouse seule est étroite et
		// profonde, façade sur rue : son faîtage court parallèlement à la rue, donc en travers de
		// l'emprise. Une rangée entière (emprise large) garde son faîtage dans la longueur.
		FObb Roof = Obb;
		if (Obb.HalfS * 2.0 < 7.0 && Obb.HalfL > Obb.HalfS * 1.3)
		{
			Swap(Roof.AxisL, Roof.AxisS);
			Swap(Roof.HalfL, Roof.HalfS);
		}
		const bool bGable = Area / (4.0 * Roof.HalfL * Roof.HalfS) > 0.8 && Roof.HalfS >= 1.5 && Roof.HalfS <= 15.0;
		const double Rise = bGable ? FMath::Min(Roof.HalfS * 0.42, 3.5) : 0.0; // pente d'environ 23°
		const double Top = Ground + B.HeightM;
		const double Eave = bGable ? FMath::Max(Ground + 3.2, Top - Rise) : Top;
		const double Base = Ground - 0.6; // enterré : pas de jour sous les murs sur les rues en pente
		const FColor Colour = Palette[((static_cast<uint64>(B.Id) * 2654435761ull) >> 7) % UE_ARRAY_COUNT(Palette)];
		const FVector2f Seed(static_cast<float>((B.Id % 997) / 997.0), 0.f);

		// Murs.
		double U = 0.0;
		for (int32 i = 0; i < L.Num(); ++i)
		{
			const FVector2D A = L[i], C = L[(i + 1) % L.Num()];
			const double Len = FVector2D::Distance(A, C);
			if (Len < 0.05) continue;
			const FVector2D Mid = (A + C) * 0.5, Dir = (C - A) / Len, Out(Dir.Y, -Dir.X);
			const FVector3f Nrm = (ToW(Mid + Out, Ground) - ToW(Mid, Ground)).GetSafeNormal();
			const float Hgt = static_cast<float>(Eave - Ground);
			const int32 a = Mesh.AddVertex(ToW(A, Base), Nrm, FVector2f(U, -0.6f), Seed, Colour);
			const int32 b = Mesh.AddVertex(ToW(C, Base), Nrm, FVector2f(U + Len, -0.6f), Seed, Colour);
			const int32 c = Mesh.AddVertex(ToW(C, Eave), Nrm, FVector2f(U + Len, Hgt), Seed, Colour);
			const int32 d = Mesh.AddVertex(ToW(A, Eave), Nrm, FVector2f(U, Hgt), Seed, Colour);
			Tri(SFacade, a, b, c, Nrm);
			Tri(SFacade, a, c, d, Nrm);
			U += Len;
		}

		if (bGable)
		{
			// Toit à deux pans sur le rectangle minimal, débord de 0,4 m ; pignons aux extrémités.
			// Une rangée de shophouses = des travées d'environ 5 m : chaque travée a sa teinte de
			// tuiles, et un mur coupe-feu dépasse du toit entre deux travées (rythme de Chinatown).
			const double O = 0.4, Slope = Rise / Roof.HalfS;
			const FVector2D CS = Roof.AxisS * (Roof.HalfS + O);
			const double Ridge = Eave + Rise, Low = Eave - O * Slope;
			const int32 Units = FMath::Max(1, FMath::RoundToInt(Roof.HalfL * 2.0 / 5.0));
			const double UnitLen = (Roof.HalfL * 2.0 + 2.0 * O) / Units;
			for (int32 Unit = 0; Unit < Units; ++Unit)
			{
				const uint32 H = Hash32(B.Id * 31 + Unit);
				const uint8 Tint = static_cast<uint8>(200 + H % 56), Warm = static_cast<uint8>(FMath::Min(255, Tint + int32((H >> 8) % 20)));
				const FColor RoofColour(Warm, Tint, static_cast<uint8>(Tint - (H >> 16) % 40));
				const FVector2D R0 = Roof.Centre + Roof.AxisL * (-Roof.HalfL - O + Unit * UnitLen);
				const FVector2D R1 = R0 + Roof.AxisL * UnitLen;
				// UV en mètres : u le long du faîtage, v dans la pente (motif de tuiles canal du matériau).
				const float UL = static_cast<float>(UnitLen), SL = static_cast<float>(FMath::Sqrt(FMath::Square(Roof.HalfS + O) + FMath::Square(Ridge - Low)));
				const float U0 = static_cast<float>(Unit * UnitLen);
				for (const double Side : {-1.0, 1.0})
				{
					const FVector2D E0 = R0 + CS * Side, E1 = R1 + CS * Side;
					const int32 r0 = Mesh.AddVertex(ToW(R0, Ridge), Up, FVector2f(U0, 0.f), Seed, RoofColour);
					const int32 r1 = Mesh.AddVertex(ToW(R1, Ridge), Up, FVector2f(U0 + UL, 0.f), Seed, RoofColour);
					const int32 e1 = Mesh.AddVertex(ToW(E1, Low), Up, FVector2f(U0 + UL, SL), Seed, RoofColour);
					const int32 e0 = Mesh.AddVertex(ToW(E0, Low), Up, FVector2f(U0, SL), Seed, RoofColour);
					FVector3f Nrm = FVector3f::CrossProduct(Mesh.Positions[r1] - Mesh.Positions[r0], Mesh.Positions[e0] - Mesh.Positions[r0]).GetSafeNormal();
					if (FVector3f::DotProduct(Nrm, Up) < 0.f) Nrm = -Nrm;
					for (const int32 v : {r0, r1, e1, e0}) Mesh.Normals[v] = Nrm;
					Tri(SRoofTiles, r0, r1, e1, Nrm);
					Tri(SRoofTiles, r0, e1, e0, Nrm);
				}
				if (Unit > 0)
				{
					// Coupe-feu : profil du pignon rehaussé de 0,35 m, deux faces.
					const FVector2D S = Roof.AxisS * Roof.HalfS;
					const FVector3f Nrm = (ToW(R0 + Roof.AxisL, Eave) - ToW(R0, Eave)).GetSafeNormal();
					const FColor Wall(220, 214, 200);
					const int32 a = Mesh.AddVertex(ToW(R0 - S, Eave - 0.2), Nrm, FVector2f(0.f, 0.5f), Seed, Wall);
					const int32 b = Mesh.AddVertex(ToW(R0 + S, Eave - 0.2), Nrm, FVector2f(1.f, 0.5f), Seed, Wall);
					const int32 c = Mesh.AddVertex(ToW(R0 + S, Eave + 0.35), Nrm, FVector2f(1.f, 0.5f), Seed, Wall);
					const int32 d = Mesh.AddVertex(ToW(R0, Ridge + 0.35), Nrm, FVector2f(0.5f, 0.5f), Seed, Wall);
					const int32 e = Mesh.AddVertex(ToW(R0 - S, Eave + 0.35), Nrm, FVector2f(0.f, 0.5f), Seed, Wall);
					for (const FVector3f& Face : {Nrm, -Nrm})
					{
						Tri(SFacade, a, b, c, Face);
						Tri(SFacade, a, c, d, Face);
						Tri(SFacade, a, d, e, Face);
					}
				}
			}
			for (const double End : {-1.0, 1.0})
			{
				const FVector2D G = Roof.Centre + Roof.AxisL * (Roof.HalfL * End);
				const FVector2D S = Roof.AxisS * Roof.HalfS;
				const FVector3f Nrm = (ToW(G + Roof.AxisL * End, Eave) - ToW(G, Eave)).GetSafeNormal();
				const int32 a = Mesh.AddVertex(ToW(G - S, Eave), Nrm, FVector2f(0.f, 0.5f), Seed, Colour);
				const int32 b = Mesh.AddVertex(ToW(G + S, Eave), Nrm, FVector2f(1.f, 0.5f), Seed, Colour);
				const int32 c = Mesh.AddVertex(ToW(G, Ridge), Nrm, FVector2f(0.5f, 0.5f), Seed, Colour);
				Tri(SFacade, a, b, c, Nrm);
			}
		}
		else
		{
			TArray<int32> Tris;
			if (Triangulate(L, Tris))
			{
				const int32 First = Mesh.Positions.Num();
				const uint8 Grey = static_cast<uint8>(190 + Hash32(B.Id) % 66);
				for (const FVector2D& P : L) Mesh.AddVertex(ToW(P, Top), Up, FVector2f(P.X, P.Y), Seed, FColor(Grey, Grey, Grey));
				for (int32 t = 0; t + 2 < Tris.Num(); t += 3)
				{
					Tri(SRoofFlat, First + Tris[t], First + Tris[t + 1], First + Tris[t + 2], Up);
				}
			}
		}

		// Découpe de la tuile sur l'emprise élargie de 0,8 m (façades « blob » comprises).
		FSingaporeRing Ring;
		for (const FVector2D& P : OffsetOutward(L, 0.8)) Ring.Add(SingaporeData::ToLonLat(P));
		const FVector2D FirstPoint = Ring[0]; // copie : Add(Ring[0]) référencerait le tableau qui grandit
		Ring.Add(FirstPoint);
		if (ACesiumCartographicPolygon* Clip = SpawnClipPolygon(Ring)) BuildingClips.Add(Clip);
		++Count;
	}

	if (Mesh.Positions.Num() > 0)
	{
		UProceduralMeshComponent* Component = NewObject<UProceduralMeshComponent>(this);
		Component->SetupAttachment(RootComponent);
		Component->SetMobility(EComponentMobility::Movable);
		Component->SetCollisionEnabled(ECollisionEnabled::NoCollision); // les collisions des tuiles restent
		Component->SetCustomDepthStencilValue(1);
		Component->SetRenderCustomDepth(true); // pas de fenêtres du post-process : la façade a les siennes
		Component->RegisterComponent();
		Mesh.ApplyTo(Component, {Assets.Facade, Assets.RoofTiles, Assets.RoofFlat}, false);
		ShopComponents.Add(Component);
	}
	UE_LOG(LogSingapore, Display, TEXT("Bâtiments générés : %d (%d sommets, %.0f ms)"), Count, Mesh.Positions.Num(),
		(FPlatformTime::Seconds() - Start) * 1000.0);
}
