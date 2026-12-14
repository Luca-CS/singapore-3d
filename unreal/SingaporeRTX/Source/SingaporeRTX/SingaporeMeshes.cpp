#include "SingaporeMeshes.h"
#include "SingaporeRTX.h"

#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "MeshDescription.h"
#include "ProceduralMeshComponent.h"
#include "StaticMeshAttributes.h"

namespace
{
	constexpr float M = 100.f; // cm par mètre

	float Hash(uint32 Seed)
	{
		Seed = (Seed ^ 61u) ^ (Seed >> 16);
		Seed *= 9u;
		Seed ^= Seed >> 4;
		Seed *= 0x27d4eb2du;
		Seed ^= Seed >> 15;
		return (Seed & 0xFFFFFF) / float(0xFFFFFF);
	}

	FVector3f AnyTangent(const FVector3f& N)
	{
		const FVector3f Ref = FMath::Abs(N.Z) < 0.9f ? FVector3f(0, 0, 1) : FVector3f(1, 0, 0);
		return FVector3f::CrossProduct(Ref, N).GetSafeNormal();
	}
}

// ---------------------------------------------------------------------------
// Construction de géométrie
// ---------------------------------------------------------------------------

int32 FSingaporeMeshData::AddVertex(const FVector3f& P, const FVector3f& N, const FVector2f& UV, const FVector2f& UVb, FColor Color)
{
	Positions.Add(P);
	Normals.Add(N);
	UV0.Add(UV);
	UV1.Add(UVb);
	Colors.Add(Color);
	return Positions.Num() - 1;
}

void FSingaporeMeshData::AddTriangle(int32 SectionIndex, int32 A, int32 B, int32 C)
{
	// Les primitives sont écrites avec (B - A) × (C - A) dans le sens de la normale ; le rendu
	// d'Unreal (repère main gauche) voit de face l'ordre inverse : vérifié en jeu (eau, chaussées).
	FSection& S = Section(SectionIndex);
	S.Indices.Add(A);
	S.Indices.Add(C);
	S.Indices.Add(B);
}

void FSingaporeMeshData::AddBox(int32 SectionIndex, const FVector3f& Center, const FVector3f& Half, const FQuat4f& Rotation, FColor Color)
{
	static const FVector3f Normals6[6] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}};
	for (const FVector3f& Nl : Normals6)
	{
		const FVector3f U = AnyTangent(Nl);
		const FVector3f V = FVector3f::CrossProduct(Nl, U);
		const FVector3f Corners[4] = {Nl + U + V, Nl - U + V, Nl - U - V, Nl + U - V};
		int32 Idx[4];
		for (int32 i = 0; i < 4; ++i)
		{
			const FVector3f Local = Corners[i] * Half;
			const FVector3f P = Center + Rotation.RotateVector(Local);
			Idx[i] = AddVertex(P, Rotation.RotateVector(Nl), FVector2f((i == 0 || i == 3) ? 1.f : 0.f, i < 2 ? 1.f : 0.f), FVector2f::ZeroVector, Color);
		}
		// Ordre (a, b, c) avec (b - a) × (c - a) suivant la normale (voir AddTriangle).
		AddQuad(SectionIndex, Idx[0], Idx[1], Idx[2], Idx[3]);
	}
}

void FSingaporeMeshData::AddCylinder(int32 SectionIndex, const FVector3f& A, const FVector3f& B, float RadiusA, float RadiusB, int32 Segments, bool bCaps)
{
	const FVector3f Axis = (B - A).GetSafeNormal();
	const FVector3f U = AnyTangent(Axis);
	const FVector3f V = FVector3f::CrossProduct(Axis, U);
	const float Length = (B - A).Size();
	const int32 First = Positions.Num();
	for (int32 i = 0; i <= Segments; ++i)
	{
		const float T = 2.f * PI * i / Segments;
		const FVector3f Dir = U * FMath::Cos(T) + V * FMath::Sin(T);
		const FVector3f Nrm = (Dir + Axis * ((RadiusA - RadiusB) / FMath::Max(Length, 1.f))).GetSafeNormal();
		AddVertex(A + Dir * RadiusA, Nrm, FVector2f(float(i) / Segments, 0.f));
		AddVertex(B + Dir * RadiusB, Nrm, FVector2f(float(i) / Segments, Length / M));
	}
	for (int32 i = 0; i < Segments; ++i)
	{
		const int32 a = First + i * 2;
		AddQuad(SectionIndex, a, a + 2, a + 3, a + 1);
	}
	if (bCaps && RadiusB > 0.f)
	{
		const int32 Center = AddVertex(B, Axis, FVector2f(0.5f, 0.5f));
		const int32 Ring = Positions.Num();
		for (int32 i = 0; i <= Segments; ++i)
		{
			const float T = 2.f * PI * i / Segments;
			AddVertex(B + (U * FMath::Cos(T) + V * FMath::Sin(T)) * RadiusB, Axis);
		}
		for (int32 i = 0; i < Segments; ++i)
		{
			AddTriangle(SectionIndex, Center, Ring + i, Ring + i + 1);
		}
	}
}

void FSingaporeMeshData::AddBlob(int32 SectionIndex, const FVector3f& Center, const FVector3f& Radii, int32 Rings, int32 Segments, float Noise, uint32 Seed, FColor Color)
{
	const int32 First = Positions.Num();
	for (int32 r = 0; r <= Rings; ++r)
	{
		const float Phi = PI * r / Rings;
		for (int32 s = 0; s <= Segments; ++s)
		{
			const float Theta = 2.f * PI * (s % Segments) / Segments;
			const FVector3f Dir(FMath::Sin(Phi) * FMath::Cos(Theta), FMath::Sin(Phi) * FMath::Sin(Theta), FMath::Cos(Phi));
			const uint32 Key = Seed * 7919u + uint32(r) * 131u + uint32(s % Segments);
			const float Bump = (r == 0 || r == Rings) ? 1.f : 1.f + Noise * (Hash(Key) - 0.5f) * 2.f;
			AddVertex(Center + Dir * Radii * Bump, (Dir / Radii).GetSafeNormal(), FVector2f(float(s) / Segments, float(r) / Rings), FVector2f::ZeroVector, Color);
		}
	}
	for (int32 r = 0; r < Rings; ++r)
	{
		for (int32 s = 0; s < Segments; ++s)
		{
			const int32 a = First + r * (Segments + 1) + s;
			const int32 b = a + Segments + 1;
			AddQuad(SectionIndex, a, b, b + 1, a + 1);
		}
	}
}

void FSingaporeMeshData::AddDisc(int32 SectionIndex, const FVector3f& Center, float Radius, int32 Segments)
{
	const int32 C = AddVertex(Center, FVector3f(0, 0, 1), FVector2f(0.5f, 0.5f));
	const int32 First = Positions.Num();
	for (int32 i = 0; i <= Segments; ++i)
	{
		const float T = 2.f * PI * i / Segments;
		AddVertex(Center + FVector3f(FMath::Cos(T), FMath::Sin(T), 0.f) * Radius, FVector3f(0, 0, 1),
			FVector2f(0.5f + 0.5f * FMath::Cos(T), 0.5f + 0.5f * FMath::Sin(T)));
	}
	for (int32 i = 0; i < Segments; ++i)
	{
		AddTriangle(SectionIndex, C, First + i, First + i + 1);
	}
}

UStaticMesh* FSingaporeMeshData::BuildStaticMesh(UObject* Outer, FName Name, const TArray<UMaterialInterface*>& Materials) const
{
	FMeshDescription Description;
	FStaticMeshAttributes Attributes(Description);
	Attributes.Register();

	TVertexAttributesRef<FVector3f> VertexPositions = Attributes.GetVertexPositions();
	TVertexInstanceAttributesRef<FVector3f> InstanceNormals = Attributes.GetVertexInstanceNormals();
	TVertexInstanceAttributesRef<FVector3f> InstanceTangents = Attributes.GetVertexInstanceTangents();
	TVertexInstanceAttributesRef<float> InstanceSigns = Attributes.GetVertexInstanceBinormalSigns();
	TVertexInstanceAttributesRef<FVector2f> InstanceUVs = Attributes.GetVertexInstanceUVs();
	TVertexInstanceAttributesRef<FVector4f> InstanceColors = Attributes.GetVertexInstanceColors();
	TPolygonGroupAttributesRef<FName> SlotNames = Attributes.GetPolygonGroupMaterialSlotNames();
	InstanceUVs.SetNumChannels(2);

	TArray<FVertexID> Vertices;
	Vertices.Reserve(Positions.Num());
	for (const FVector3f& P : Positions)
	{
		const FVertexID V = Description.CreateVertex();
		VertexPositions[V] = P;
		Vertices.Add(V);
	}

	UStaticMesh* Mesh = NewObject<UStaticMesh>(Outer, Name);
	for (int32 s = 0; s < Sections.Num(); ++s)
	{
		const FName Slot(*FString::Printf(TEXT("Slot%d"), s));
		const FPolygonGroupID Group = Description.CreatePolygonGroup();
		SlotNames[Group] = Slot;
		const TArray<int32>& Idx = Sections[s].Indices;
		for (int32 t = 0; t + 2 < Idx.Num(); t += 3)
		{
			TArray<FVertexInstanceID, TInlineAllocator<3>> Corners;
			for (int32 c = 0; c < 3; ++c)
			{
				const int32 i = Idx[t + c];
				const FVertexInstanceID I = Description.CreateVertexInstance(Vertices[i]);
				InstanceNormals[I] = Normals[i];
				InstanceTangents[I] = AnyTangent(Normals[i]);
				InstanceSigns[I] = 1.f;
				InstanceUVs.Set(I, 0, UV0[i]);
				InstanceUVs.Set(I, 1, UV1[i]);
				InstanceColors[I] = FVector4f(FLinearColor(Colors[i]));
				Corners.Add(I);
			}
			Description.CreateTriangle(Group, Corners);
		}
#if WITH_EDITORONLY_DATA
		FStaticMaterial& Mat = Mesh->GetStaticMaterials().Add_GetRef(FStaticMaterial(Materials.IsValidIndex(s) ? Materials[s] : nullptr, Slot, Slot));
#else
		FStaticMaterial& Mat = Mesh->GetStaticMaterials().Add_GetRef(FStaticMaterial(Materials.IsValidIndex(s) ? Materials[s] : nullptr, Slot));
#endif
		Mat.UVChannelData = FMeshUVChannelInfo(1.0f); // sinon le streaming de textures de la build jeu lève un ensure
	}

	UStaticMesh::FBuildMeshDescriptionsParams Params;
	Params.bFastBuild = true;
	Params.bBuildSimpleCollision = false;
	Params.bAllowCpuAccess = false;
	Mesh->BuildFromMeshDescriptions({&Description}, Params);
	return Mesh;
}

void FSingaporeMeshData::ApplyTo(UProceduralMeshComponent* Component, const TArray<UMaterialInterface*>& Materials, bool bCollision) const
{
	TArray<FVector> P;
	TArray<FVector> N;
	TArray<FVector2D> U0;
	TArray<FVector2D> U1;
	TArray<FColor> C;
	TArray<FProcMeshTangent> T;
	P.Reserve(Positions.Num());
	for (int32 i = 0; i < Positions.Num(); ++i)
	{
		P.Add(FVector(Positions[i]));
		N.Add(FVector(Normals[i]));
		U0.Add(FVector2D(UV0[i]));
		U1.Add(FVector2D(UV1[i]));
		C.Add(Colors[i]);
		T.Add(FProcMeshTangent(FVector(AnyTangent(Normals[i])), false));
	}
	// Chaque section reçoit tous les sommets ; l'index ne référence que les siens (simple et suffisant ici).
	for (int32 s = 0; s < Sections.Num(); ++s)
	{
		if (Sections[s].Indices.Num() == 0)
		{
			continue;
		}
		const TArray<FVector2D> Empty;
		Component->CreateMeshSection(s, P, Sections[s].Indices, N, U0, U1, Empty, Empty, C, T, bCollision);
		if (Materials.IsValidIndex(s))
		{
			Component->SetMaterial(s, Materials[s]);
		}
	}
}

// ---------------------------------------------------------------------------
// Modèles
// ---------------------------------------------------------------------------

namespace
{
	enum ETreeSlot { Bark = 0, Leaf = 1 };

	FSingaporeMeshData MakeTree(ESingaporeTreeKind Kind)
	{
		FSingaporeMeshData D;
		const FColor Light(170, 255, 140), Dark(90, 160, 80);
		switch (Kind)
		{
		case ESingaporeTreeKind::Rain: // parasol très large, tronc court qui se divise
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0, 0, 3.5f * M}, 0.55f * M, 0.4f * M, 10);
			for (int32 i = 0; i < 5; ++i)
			{
				const float A = 2.f * PI * i / 5;
				D.AddCylinder(Bark, {0, 0, 3.3f * M}, {FMath::Cos(A) * 4.5f * M, FMath::Sin(A) * 4.5f * M, 7.2f * M}, 0.3f * M, 0.12f * M, 6, false);
			}
			for (int32 i = 0; i < 9; ++i)
			{
				const float A = 2.f * PI * i / 9;
				const float R = i == 0 ? 0.f : 6.0f * M;
				D.AddBlob(Leaf, {FMath::Cos(A) * R, FMath::Sin(A) * R, 8.2f * M}, {4.2f * M, 4.2f * M, 1.9f * M}, 7, 10, 0.25f, 11 + i, i % 2 ? Light : Dark);
			}
			break;
		}
		case ESingaporeTreeKind::Palm: // stipe fin, couronne de palmes retombantes
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0.4f * M, 0, 9.0f * M}, 0.22f * M, 0.16f * M, 8);
			for (int32 i = 0; i < 11; ++i)
			{
				const float A = 2.f * PI * i / 11 + 0.3f * (i % 2);
				const FVector3f Dir(FMath::Cos(A), FMath::Sin(A), 0.f);
				const FVector3f Base(0.4f * M, 0, 9.0f * M);
				const FVector3f Mid = Base + Dir * 1.8f * M + FVector3f(0, 0, 0.7f * M);
				const FVector3f Tip = Base + Dir * 3.4f * M - FVector3f(0, 0, 0.9f * M);
				const FQuat4f R1 = FRotationMatrix44f::MakeFromXZ(Mid - Base, FVector3f(0, 0, 1)).ToQuat();
				const FQuat4f R2 = FRotationMatrix44f::MakeFromXZ(Tip - Mid, FVector3f(0, 0, 1)).ToQuat();
				D.AddBox(Leaf, (Base + Mid) * 0.5f, {(Mid - Base).Size() * 0.5f, 0.45f * M, 0.04f * M}, R1, Light);
				D.AddBox(Leaf, (Mid + Tip) * 0.5f, {(Tip - Mid).Size() * 0.5f, 0.35f * M, 0.04f * M}, R2, Dark);
			}
			D.AddBlob(Leaf, {0.4f * M, 0, 9.0f * M}, {0.6f * M, 0.6f * M, 0.5f * M}, 5, 8, 0.1f, 3, Dark);
			break;
		}
		case ESingaporeTreeKind::Tembusu: // haut et étroit, couronne irrégulière
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0, 0, 9.0f * M}, 0.4f * M, 0.18f * M, 8);
			for (int32 i = 0; i < 6; ++i)
			{
				const float A = 1.9f * i;
				D.AddBlob(Leaf, {FMath::Cos(A) * 1.2f * M, FMath::Sin(A) * 1.2f * M, (5.5f + i * 0.9f) * M}, {2.0f * M, 2.0f * M, 1.6f * M}, 6, 8, 0.3f, 31 + i, i % 2 ? Light : Dark);
			}
			break;
		}
		case ESingaporeTreeKind::Angsana: // dôme aux branches retombantes
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0, 0, 4.5f * M}, 0.45f * M, 0.3f * M, 8);
			D.AddBlob(Leaf, {0, 0, 7.0f * M}, {5.0f * M, 5.0f * M, 3.2f * M}, 8, 12, 0.22f, 41, Dark);
			for (int32 i = 0; i < 6; ++i)
			{
				const float A = 2.f * PI * i / 6;
				D.AddBlob(Leaf, {FMath::Cos(A) * 4.0f * M, FMath::Sin(A) * 4.0f * M, 5.2f * M}, {2.2f * M, 2.2f * M, 2.0f * M}, 6, 8, 0.25f, 51 + i, Light);
			}
			break;
		}
		case ESingaporeTreeKind::Conifer:
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0, 0, 10.0f * M}, 0.3f * M, 0.08f * M, 8);
			for (int32 i = 0; i < 5; ++i)
			{
				const float R = (2.6f - i * 0.45f) * M;
				D.AddBlob(Leaf, {0, 0, (3.0f + i * 1.5f) * M}, {R, R, 1.0f * M}, 5, 10, 0.2f, 61 + i, i % 2 ? Light : Dark);
			}
			break;
		}
		default: // feuillu générique
		{
			D.AddCylinder(Bark, {0, 0, 0}, {0, 0, 5.5f * M}, 0.3f * M, 0.18f * M, 8);
			D.AddBlob(Leaf, {0, 0, 7.0f * M}, {3.4f * M, 3.4f * M, 2.8f * M}, 7, 10, 0.25f, 71, Dark);
			for (int32 i = 0; i < 4; ++i)
			{
				const float A = 2.f * PI * i / 4 + 0.5f;
				D.AddBlob(Leaf, {FMath::Cos(A) * 2.2f * M, FMath::Sin(A) * 2.2f * M, (6.0f + (i % 2)) * M}, {2.0f * M, 2.0f * M, 1.8f * M}, 6, 8, 0.3f, 81 + i, Light);
			}
			break;
		}
		}
		return D;
	}

	enum EVehicleSlot { Body = 0, Glass = 1, Tire = 2, Head = 3, Tail = 4, Interior = 5 };

	/** Berline (longueur 4,6 m) le long de +X, posée sur Z = 0. */
	FSingaporeMeshData MakeCar(bool bTaxiSign)
	{
		FSingaporeMeshData D;
		D.AddBox(Body, {0, 0, 0.62f * M}, {2.3f * M, 0.9f * M, 0.32f * M});
		D.AddBox(Body, {2.05f * M, 0, 0.88f * M}, {0.25f * M, 0.86f * M, 0.08f * M}, FQuat4f(FVector3f(0, 1, 0), 0.25f));
		D.AddBox(Glass, {-0.15f * M, 0, 1.2f * M}, {1.25f * M, 0.8f * M, 0.27f * M});
		D.AddBox(Body, {-0.15f * M, 0, 1.49f * M}, {1.05f * M, 0.76f * M, 0.04f * M});
		for (int32 i = 0; i < 4; ++i)
		{
			const float X = (i < 2 ? 1.45f : -1.45f) * M;
			const float Y = (i % 2 ? 0.82f : -0.82f) * M;
			D.AddCylinder(Tire, {X, Y - 0.12f * M * FMath::Sign(Y), 0.33f * M}, {X, Y + 0.02f * M * FMath::Sign(Y), 0.33f * M}, 0.33f * M, 0.33f * M, 10);
		}
		for (int32 s = -1; s <= 1; s += 2)
		{
			D.AddBox(Head, {2.31f * M, s * 0.62f * M, 0.72f * M}, {0.02f * M, 0.18f * M, 0.07f * M});
			D.AddBox(Tail, {-2.31f * M, s * 0.65f * M, 0.78f * M}, {0.02f * M, 0.16f * M, 0.06f * M});
		}
		if (bTaxiSign)
		{
			D.AddBox(Head, {-0.2f * M, 0, 1.6f * M}, {0.25f * M, 0.12f * M, 0.08f * M});
		}
		return D;
	}

	/** Bus à impériale (11,5 × 2,5 × 4,4 m), livrée verte des bus de Singapour. */
	FSingaporeMeshData MakeBus()
	{
		FSingaporeMeshData D;
		D.AddBox(Body, {0, 0, 1.0f * M}, {5.75f * M, 1.25f * M, 0.65f * M});
		D.AddBox(Interior, {0, 0, 2.05f * M}, {5.7f * M, 1.22f * M, 0.4f * M});
		D.AddBox(Body, {0, 0, 2.65f * M}, {5.75f * M, 1.25f * M, 0.2f * M});
		D.AddBox(Interior, {0, 0, 3.4f * M}, {5.7f * M, 1.22f * M, 0.55f * M});
		D.AddBox(Body, {0, 0, 4.15f * M}, {5.75f * M, 1.25f * M, 0.2f * M});
		for (int32 i = 0; i < 4; ++i)
		{
			const float X = (i < 2 ? 3.6f : -3.2f) * M;
			const float Y = (i % 2 ? 1.1f : -1.1f) * M;
			D.AddCylinder(Tire, {X, Y - 0.15f * M * FMath::Sign(Y), 0.5f * M}, {X, Y + 0.05f * M * FMath::Sign(Y), 0.5f * M}, 0.5f * M, 0.5f * M, 10);
		}
		for (int32 s = -1; s <= 1; s += 2)
		{
			D.AddBox(Head, {5.77f * M, s * 0.9f * M, 0.7f * M}, {0.02f * M, 0.2f * M, 0.1f * M});
			D.AddBox(Tail, {-5.77f * M, s * 0.95f * M, 0.9f * M}, {0.02f * M, 0.15f * M, 0.15f * M});
		}
		return D;
	}

	/** Voiture de MRT (23 m), bande de couleur de la ligne via la peinture par instance. */
	FSingaporeMeshData MakeTrainCar()
	{
		FSingaporeMeshData D;
		D.AddBox(Body, {0, 0, 2.2f * M}, {11.5f * M, 1.6f * M, 1.5f * M});
		D.AddBox(Interior, {0, 0, 2.45f * M}, {11.55f * M, 1.65f * M, 0.55f * M});
		D.AddBox(Body, {0, 0, 1.15f * M}, {11.52f * M, 1.62f * M, 0.25f * M});
		D.AddBox(Tire, {6.5f * M, 0, 0.5f * M}, {1.4f * M, 1.2f * M, 0.4f * M});
		D.AddBox(Tire, {-6.5f * M, 0, 0.5f * M}, {1.4f * M, 1.2f * M, 0.4f * M});
		return D;
	}

	/** Lampadaire singapourien : mât gris de 9 m, crosse et tête LED. */
	FSingaporeMeshData MakeStreetLamp()
	{
		FSingaporeMeshData D;
		D.AddCylinder(0, {0, 0, 0}, {0, 0, 9.0f * M}, 0.12f * M, 0.07f * M, 8);
		D.AddCylinder(0, {0, 0, 8.8f * M}, {1.8f * M, 0, 9.3f * M}, 0.05f * M, 0.05f * M, 6, false);
		D.AddBox(0, {1.9f * M, 0, 9.3f * M}, {0.45f * M, 0.16f * M, 0.07f * M});
		D.AddBox(1, {1.9f * M, 0, 9.22f * M}, {0.4f * M, 0.13f * M, 0.02f * M});
		return D;
	}

	/** Feu tricolore sur poteau (signaux en émissif). */
	FSingaporeMeshData MakeTrafficLight()
	{
		FSingaporeMeshData D;
		D.AddCylinder(0, {0, 0, 0}, {0, 0, 3.6f * M}, 0.08f * M, 0.08f * M, 8);
		D.AddBox(0, {0, 0, 3.2f * M}, {0.15f * M, 0.18f * M, 0.5f * M});
		D.AddBox(1, {0.16f * M, 0, 3.55f * M}, {0.01f * M, 0.1f * M, 0.1f * M});
		return D;
	}

	/** Piéton stylisé (1,7 m). */
	FSingaporeMeshData MakePedestrian()
	{
		FSingaporeMeshData D;
		D.AddCylinder(0, {0, 0.1f * M, 0}, {0, 0.1f * M, 0.85f * M}, 0.08f * M, 0.1f * M, 6);
		D.AddCylinder(0, {0, -0.1f * M, 0}, {0, -0.1f * M, 0.85f * M}, 0.08f * M, 0.1f * M, 6);
		D.AddCylinder(1, {0, 0, 0.85f * M}, {0, 0, 1.45f * M}, 0.2f * M, 0.22f * M, 8);
		D.AddBlob(2, {0, 0, 1.6f * M}, {0.11f * M, 0.11f * M, 0.13f * M}, 5, 8, 0.f, 1);
		return D;
	}
}

FVector2f FSingaporeAssets::TreeModelSize(ESingaporeTreeKind Kind)
{
	switch (Kind)
	{
	case ESingaporeTreeKind::Rain: return {10.2f, 10.0f};
	case ESingaporeTreeKind::Palm: return {9.6f, 3.6f};
	case ESingaporeTreeKind::Tembusu: return {12.0f, 3.2f};
	case ESingaporeTreeKind::Angsana: return {10.2f, 6.2f};
	case ESingaporeTreeKind::Conifer: return {10.5f, 2.6f};
	default: return {9.8f, 4.4f};
	}
}

FSingaporeAssets& FSingaporeAssets::Get()
{
	static FSingaporeAssets Instance;
	return Instance;
}

UMaterialInterface* FSingaporeAssets::LoadMaterial(const TCHAR* Name)
{
	const FString Path = FString::Printf(TEXT("/Game/Singapore/Materials/%s.%s"), Name, Name);
	UMaterialInterface* Material = LoadObject<UMaterialInterface>(nullptr, *Path);
	if (!Material)
	{
		UE_LOG(LogSingapore, Warning, TEXT("Matériau absent : %s (lancer tools/setup-level.ps1)"), *Path);
	}
	return Material;
}

UMaterialInstanceDynamic* FSingaporeAssets::MakeGlow(UObject* Outer, const FLinearColor& Color)
{
	UMaterialInterface* Base = LoadMaterial(TEXT("M_SG_Glow"));
	if (!Base)
	{
		return nullptr;
	}
	UMaterialInstanceDynamic* Mid = UMaterialInstanceDynamic::Create(Base, Outer);
	Mid->SetVectorParameterValue(TEXT("Color"), Color);
	Owned.Add(Mid);
	return Mid;
}

void FSingaporeAssets::Initialize(UObject* Outer)
{
	if (bReady)
	{
		return;
	}
	UObject* Package = GetTransientPackage();

	Asphalt = LoadMaterial(TEXT("M_SG_Asphalt"));
	Sidewalk = LoadMaterial(TEXT("M_SG_Sidewalk"));
	Curb = LoadMaterial(TEXT("M_SG_Curb"));
	Water = LoadMaterial(TEXT("M_SG_Water"));
	Grass = LoadMaterial(TEXT("M_SG_Grass"));
	Leaves = LoadMaterial(TEXT("M_SG_Leaves"));
	Bark = LoadMaterial(TEXT("M_SG_Bark"));
	Metal = LoadMaterial(TEXT("M_SG_Metal"));
	Glass = LoadMaterial(TEXT("M_SG_Glass"));
	Paint = LoadMaterial(TEXT("M_SG_Paint"));
	Tire = LoadMaterial(TEXT("M_SG_Tire"));
	for (UMaterialInterface* Mat : {Asphalt, Sidewalk, Curb, Water, Grass, Leaves, Bark, Metal, Glass, Paint, Tire})
	{
		if (Mat) Owned.Add(Mat);
	}

	LampGlow = MakeGlow(Package, FLinearColor(1.0f, 0.85f, 0.62f));
	WindowGlow = MakeGlow(Package, FLinearColor(1.0f, 0.93f, 0.8f));
	HeadLight = MakeGlow(Package, FLinearColor(1.0f, 0.97f, 0.9f));
	TailLight = MakeGlow(Package, FLinearColor(1.0f, 0.05f, 0.02f));
	SignalGlow = MakeGlow(Package, FLinearColor(0.1f, 1.0f, 0.3f));

	for (int32 k = 0; k < static_cast<int32>(ESingaporeTreeKind::Count); ++k)
	{
		Trees[k] = MakeTree(static_cast<ESingaporeTreeKind>(k)).BuildStaticMesh(Package, *FString::Printf(TEXT("SM_SG_Tree%d"), k), {Bark, Leaves});
		Owned.Add(Trees[k]);
	}

	FSingaporeMeshData Patch;
	Patch.AddDisc(0, FVector3f::ZeroVector, 1.f * M, 16);
	GroundPatch = Patch.BuildStaticMesh(Package, TEXT("SM_SG_GroundPatch"), {Grass});

	StreetLamp = MakeStreetLamp().BuildStaticMesh(Package, TEXT("SM_SG_StreetLamp"), {Metal, LampGlow});
	TrafficLight = MakeTrafficLight().BuildStaticMesh(Package, TEXT("SM_SG_TrafficLight"), {Metal, SignalGlow});
	const TArray<UMaterialInterface*> Vehicle = {Paint, Glass, Tire, HeadLight, TailLight, WindowGlow};
	Car = MakeCar(false).BuildStaticMesh(Package, TEXT("SM_SG_Car"), Vehicle);
	Taxi = MakeCar(true).BuildStaticMesh(Package, TEXT("SM_SG_Taxi"), Vehicle);
	Bus = MakeBus().BuildStaticMesh(Package, TEXT("SM_SG_Bus"), Vehicle);
	TrainCar = MakeTrainCar().BuildStaticMesh(Package, TEXT("SM_SG_TrainCar"), Vehicle);
	Pedestrian = MakePedestrian().BuildStaticMesh(Package, TEXT("SM_SG_Pedestrian"), {Paint, Paint, Bark});
	if (UMaterialInterface* ShopBase = LoadMaterial(TEXT("M_SG_Shopfront")))
	{
		Shopfront = UMaterialInstanceDynamic::Create(ShopBase, Package);
		Owned.Add(Shopfront);
	}
	if (UMaterialInterface* FacadeBase = LoadMaterial(TEXT("M_SG_Facade")))
	{
		Facade = UMaterialInstanceDynamic::Create(FacadeBase, Package);
		Owned.Add(Facade);
	}
	RoofTiles = LoadMaterial(TEXT("M_SG_RoofTiles"));
	RoofFlat = LoadMaterial(TEXT("M_SG_RoofFlat"));
	for (UMaterialInterface* Mat : {RoofTiles, RoofFlat})
	{
		if (Mat) Owned.Add(Mat);
	}

	FSingaporeMeshData Unit;
	Unit.AddBox(0, FVector3f::ZeroVector, FVector3f(0.5f * M));
	ShopBox = Unit.BuildStaticMesh(Package, TEXT("SM_SG_ShopBox"), {Shopfront});
	PillarBox = Unit.BuildStaticMesh(Package, TEXT("SM_SG_PillarBox"), {LoadMaterial(TEXT("M_SG_Plaster"))});

	for (UObject* Mesh : {GroundPatch, StreetLamp, TrafficLight, Car, Taxi, Bus, TrainCar, Pedestrian, ShopBox, PillarBox})
	{
		Owned.Add(Mesh);
	}

	bReady = true;
	UE_LOG(LogSingapore, Display, TEXT("Couche rue : modèles procéduraux prêts"));
}

void FSingaporeAssets::SetNight(float NightFactor)
{
	const float N = FMath::Clamp(NightFactor, 0.f, 1.f);
	// Valeurs en luminance pré-exposée proche de l'écran : lisibles de nuit, éteintes le jour.
	if (LampGlow) LampGlow->SetScalarParameterValue(TEXT("Glow"), 40.f * N);
	if (WindowGlow) WindowGlow->SetScalarParameterValue(TEXT("Glow"), 6.f * N);
	if (HeadLight) HeadLight->SetScalarParameterValue(TEXT("Glow"), 2.f + 60.f * N);
	if (TailLight) TailLight->SetScalarParameterValue(TEXT("Glow"), 2.f + 20.f * N);
	if (SignalGlow) SignalGlow->SetScalarParameterValue(TEXT("Glow"), 8.f + 30.f * N);
	if (Shopfront) Shopfront->SetScalarParameterValue(TEXT("Night"), 2.f * N); // 5 : vitrines blanches et saturées
	if (Facade) Facade->SetScalarParameterValue(TEXT("Night"), 3.f * N);
}

void FSingaporeAssets::AddReferencedObjects(FReferenceCollector& Collector)
{
	Collector.AddReferencedObjects(Owned);
}
