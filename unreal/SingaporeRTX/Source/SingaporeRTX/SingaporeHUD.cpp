#include "SingaporeHUD.h"
#include "SingaporeData.h"
#include "SingaporeEnvironment.h"
#include "SingaporeFlightPawn.h"
#include "SingaporeStreetLayer.h"
#include "SingaporeTraffic.h"

#include "CanvasItem.h"
#include "CesiumGeoreference.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Kismet/KismetSystemLibrary.h"

namespace
{
	const FLinearColor Ink(0.95f, 0.95f, 0.92f);
	const FLinearColor Dim(0.7f, 0.72f, 0.75f);
	const FLinearColor Accent(1.0f, 0.78f, 0.3f);

	enum EMenuItem { ItemResume, ItemTime, ItemTimeLapse, ItemTraffic, ItemClipping, ItemHaze, ItemMinimap, ItemQuit, ItemCount };

	FString FormatHours(double Hours)
	{
		Hours = FMath::Fmod(FMath::Fmod(Hours, 24.0) + 24.0, 24.0);
		const int32 Total = FMath::FloorToInt(Hours * 60.0 + 0.5);
		return FString::Printf(TEXT("%02d:%02d"), (Total / 60) % 24, Total % 60);
	}
}

void ASingaporeHUD::DrawPanel(float X, float Y, float W, float H, float Alpha)
{
	FCanvasTileItem Tile(FVector2D(X, Y), FVector2D(W, H), FLinearColor(0.02f, 0.025f, 0.035f, Alpha));
	Tile.BlendMode = SE_BLEND_Translucent;
	Canvas->DrawItem(Tile);
}

void ASingaporeHUD::DrawTextShadow(const FString& Text, const FLinearColor& Colour, float X, float Y, UFont* Font, float Scale)
{
	FCanvasTextItem Item(FVector2D(X, Y), FText::FromString(Text), Font, Colour);
	Item.Scale = FVector2D(Scale, Scale);
	Item.EnableShadow(FLinearColor(0, 0, 0, 0.8f));
	Canvas->DrawItem(Item);
}

void ASingaporeHUD::DrawHUD()
{
	Super::DrawHUD();
	if (!Canvas)
	{
		return;
	}
	if (!bHidden)
	{
		DrawStatus();
		if (bMinimap) DrawMinimap();
	}
	DrawCredits(); // toujours visibles (SPEC §2)
	if (bHelp) DrawHelp();
	if (bMenuOpen) DrawMenu();
}

void ASingaporeHUD::DrawStatus()
{
	const ASingaporeFlightPawn* Pawn = Cast<ASingaporeFlightPawn>(GetOwningPawn());
	const ASingaporeStreetLayer* Street = ASingaporeStreetLayer::Find(this);
	const ACesiumGeoreference* Geo = ACesiumGeoreference::GetDefaultGeoreference(this);
	if (!Pawn || !Geo)
	{
		return;
	}
	const FVector Llh = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Pawn->GetActorLocation());

	AreaTimer -= GetWorld()->GetDeltaSeconds();
	if (AreaTimer <= 0.0)
	{
		AreaTimer = 0.5;
		CachedArea = (Street && Street->GetWorldData()) ? Street->GetWorldData()->AreaNameAt(FVector2D(Llh.X, Llh.Y)) : FString();
	}

	UFont* Large = GEngine->GetLargeFont();
	UFont* Small = GEngine->GetSmallFont();
	const float S = Canvas->ClipY / 1080.f;
	const float X = 28.f * S, Y = 24.f * S;
	DrawPanel(X - 12 * S, Y - 10 * S, 430 * S, 104 * S, 0.45f);
	DrawTextShadow(CachedArea.IsEmpty() ? TEXT("Singapour") : CachedArea, Ink, X, Y, Large, S * 1.1f);
	DrawTextShadow(FString::Printf(TEXT("%s SGT   ·   %.0f m/s   ·   %.0f m"), *FormatHours(Pawn->GetLocalTime()), Pawn->GetSpeedSetting(), Llh.Z - 10.0),
		Dim, X, Y + 38 * S, Small, S * 1.3f);
	DrawTextShadow(FString::Printf(TEXT("%.5f° E  %.5f° N   ·   F1 aide   ·   Échap menu"), Llh.X, Llh.Y), Dim, X, Y + 62 * S, Small, S * 1.1f);
}

void ASingaporeHUD::DrawMinimap()
{
	const ASingaporeStreetLayer* Street = ASingaporeStreetLayer::Find(this);
	const APawn* Pawn = GetOwningPawn();
	const ACesiumGeoreference* Geo = ACesiumGeoreference::GetDefaultGeoreference(this);
	if (!Street || !Street->GetWorldData() || !Pawn || !Geo)
	{
		return;
	}
	const FSingaporeWorldData& Data = *Street->GetWorldData();
	const float S = Canvas->ClipY / 1080.f;
	const float Size = 280.f * S;
	const float X0 = Canvas->ClipX - Size - 28.f * S, Y0 = Canvas->ClipY - Size - 70.f * S;
	const FVector2D Center(X0 + Size * 0.5f, Y0 + Size * 0.5f);
	DrawPanel(X0, Y0, Size, Size, 0.6f);

	const FVector Llh = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Pawn->GetActorLocation());
	const FVector2D Me = SingaporeData::ToLocal(FVector2D(Llh.X, Llh.Y));
	const double PxPerM = (Size * 0.5) / MapRadiusM;

	auto ToMap = [&](const FVector2D& LonLat) { const FVector2D L = SingaporeData::ToLocal(LonLat) - Me; return Center + FVector2D(L.X, -L.Y) * PxPerM; };
	auto Inside = [&](const FVector2D& P) { return P.X >= X0 && P.X <= X0 + Size && P.Y >= Y0 && P.Y <= Y0 + Size; };
	auto Line = [&](const FVector2D& A, const FVector2D& B, const FLinearColor& C, float W)
	{
		if (!Inside(A) && !Inside(B)) return;
		FVector2D a = A, b = B;
		a.X = FMath::Clamp(a.X, X0, X0 + Size); a.Y = FMath::Clamp(a.Y, Y0, Y0 + Size);
		b.X = FMath::Clamp(b.X, X0, X0 + Size); b.Y = FMath::Clamp(b.Y, Y0, Y0 + Size);
		FCanvasLineItem L(a, b);
		L.SetColor(C);
		L.LineThickness = W;
		Canvas->DrawItem(L);
	};

	// Côte et îles.
	for (const FSingaporeRing& Ring : Data.Coastline)
	{
		for (int32 i = 1; i < Ring.Num(); ++i) Line(ToMap(Ring[i - 1]), ToMap(Ring[i]), FLinearColor(0.35f, 0.55f, 0.75f), 1.5f * S);
	}
	// Plans d'eau (contour des triangles grossier : sommets reliés).
	for (const FSingaporeWater& W : Data.Water)
	{
		if (W.Clip.Num() == 0) continue;
		const FSingaporeRing& Ring = W.Clip[0];
		if (!Inside(ToMap(Ring[0])) && FVector2D::Distance(SingaporeData::ToLocal(Ring[0]), Me) > MapRadiusM * 3) continue;
		for (int32 i = 1; i < Ring.Num(); ++i) Line(ToMap(Ring[i - 1]), ToMap(Ring[i]), FLinearColor(0.25f, 0.45f, 0.7f), 1.f * S);
	}
	// Routes construites autour de la caméra.
	for (const TSharedPtr<FSingaporeLaneChunk>& Chunk : Street->GetLaneChunks())
	{
		const float W = Chunk->Class <= ESingaporeRoadClass::Primary ? 2.f : 1.f;
		const FLinearColor C = Chunk->Class <= ESingaporeRoadClass::Trunk ? FLinearColor(0.95f, 0.7f, 0.3f) : FLinearColor(0.75f, 0.75f, 0.75f, 0.8f);
		for (int32 i = 1; i < Chunk->Points.Num(); ++i)
		{
			const FVector A = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Chunk->Points[i - 1]);
			const FVector B = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Chunk->Points[i]);
			Line(ToMap(FVector2D(A.X, A.Y)), ToMap(FVector2D(B.X, B.Y)), C, W * S);
		}
	}
	// MRT (toutes les voies, couleur de la ligne).
	for (const FSingaporeRail& Rail : Data.Rails)
	{
		if (Rail.Points.Num() < 2 || FVector2D::Distance(SingaporeData::ToLocal(Rail.Points[0]), Me) > MapRadiusM * 6) continue;
		for (int32 i = 1; i < Rail.Points.Num(); ++i) Line(ToMap(Rail.Points[i - 1]), ToMap(Rail.Points[i]), Rail.Colour, 2.f * S);
	}

	// Flèche de la caméra (cap dans le plan est-nord).
	FVector Forward = Pawn->GetControlRotation().Vector();
	if (const APlayerController* PC = GetOwningPlayerController())
	{
		FVector Loc; FRotator Rot;
		PC->GetPlayerViewPoint(Loc, Rot);
		Forward = Rot.Vector();
	}
	const FVector Ahead = Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Pawn->GetActorLocation() + Forward * 1000.0);
	FVector2D Dir = SingaporeData::ToLocal(FVector2D(Ahead.X, Ahead.Y)) - Me;
	Dir = FVector2D(Dir.X, -Dir.Y).GetSafeNormal();
	const FVector2D Side(-Dir.Y, Dir.X);
	const float A = 11.f * S;
	FCanvasTriangleItem Arrow(Center + Dir * A, Center - Dir * A * 0.6f + Side * A * 0.7f, Center - Dir * A * 0.6f - Side * A * 0.7f, GWhiteTexture);
	Arrow.SetColor(Accent);
	Canvas->DrawItem(Arrow);

	DrawTextShadow(FString::Printf(TEXT("N ↑   %.1f km"), MapRadiusM / 1000.0), Dim, X0 + 8 * S, Y0 + 6 * S, GEngine->GetSmallFont(), S);
}

void ASingaporeHUD::DrawCredits()
{
	const float S = Canvas->ClipY / 1080.f;
	const FString Text = TEXT("Rue : © contributeurs OpenStreetMap (ODbL) · URA Master Plan 2019 (Singapore Open Data Licence) · Arbres : NParks Trees.sg");
	DrawTextShadow(Text, FLinearColor(1, 1, 1, 0.75f), 24.f * S, Canvas->ClipY - 54.f * S, GEngine->GetSmallFont(), S * 0.95f);
}

void ASingaporeHUD::DrawHelp()
{
	const float S = Canvas->ClipY / 1080.f;
	static const TCHAR* Lines[] = {
		TEXT("Z Q S D / W A S D   se déplacer"),
		TEXT("Espace / Maj        monter / descendre"),
		TEXT("Ctrl                vitesse ×4"),
		TEXT("Molette             vitesse 2 – 1 500 m/s"),
		TEXT("1 … 9               points de vue"),
		TEXT("[ ]  ou  + −        heure ± 30 min"),
		TEXT("T                   faire défiler le temps"),
		TEXT("C                   clipping des tuiles"),
		TEXT("M                   minicarte    ,  ;  zoom"),
		TEXT("H                   masquer l'interface"),
		TEXT("F2                  capture d'écran"),
		TEXT("Échap               menu"),
	};
	const float W = 520 * S, H = (40 + UE_ARRAY_COUNT(Lines) * 26) * S;
	const float X = (Canvas->ClipX - W) * 0.5f, Y = (Canvas->ClipY - H) * 0.5f;
	DrawPanel(X, Y, W, H, 0.75f);
	DrawTextShadow(TEXT("Commandes"), Accent, X + 20 * S, Y + 12 * S, GEngine->GetMediumFont(), S);
	for (int32 i = 0; i < UE_ARRAY_COUNT(Lines); ++i)
	{
		DrawTextShadow(Lines[i], Ink, X + 20 * S, Y + (44 + i * 26) * S, GEngine->GetSmallFont(), S * 1.25f);
	}
}

void ASingaporeHUD::DrawMenu()
{
	const ASingaporeFlightPawn* Pawn = Cast<ASingaporeFlightPawn>(GetOwningPawn());
	const ASingaporeTraffic* Traffic = nullptr;
	for (TActorIterator<ASingaporeTraffic> It(GetWorld()); It; ++It) { Traffic = *It; break; }
	const ASingaporeEnvironment* Env = ASingaporeEnvironment::Find(this);

	const float S = Canvas->ClipY / 1080.f;
	const float W = 480 * S, H = (70 + ItemCount * 40) * S;
	const float X = (Canvas->ClipX - W) * 0.5f, Y = (Canvas->ClipY - H) * 0.5f;
	DrawPanel(0, 0, Canvas->ClipX, Canvas->ClipY, 0.35f);
	DrawPanel(X, Y, W, H, 0.85f);
	DrawTextShadow(TEXT("Singapore RTX"), Accent, X + 24 * S, Y + 16 * S, GEngine->GetLargeFont(), S);

	HandleMenuMouse(X, Y, W, S);
	for (int32 i = 0; i < ItemCount; ++i)
	{
		FString Label;
		switch (i)
		{
		case ItemResume: Label = TEXT("Reprendre"); break;
		case ItemTime: Label = FString::Printf(TEXT("Heure   ‹ %s ›"), Pawn ? *FormatHours(Pawn->GetLocalTime()) : TEXT("—")); break;
		case ItemTimeLapse: Label = FString::Printf(TEXT("Défilement du temps   ‹ %s ›"), Pawn && Pawn->IsTimeLapse() ? TEXT("oui") : TEXT("non")); break;
		case ItemTraffic: Label = FString::Printf(TEXT("Densité du trafic   ‹ %d %% ›"), Traffic ? FMath::RoundToInt(Traffic->GetDensity() * 100.f) : 0); break;
		case ItemClipping: Label = FString::Printf(TEXT("Clipping des tuiles   ‹ %s ›"), Env && Env->IsClippingEnabled() ? TEXT("oui") : TEXT("non")); break;
		case ItemHaze:
		{
			static const TCHAR* Names[] = {TEXT("normale"), TEXT("légère"), TEXT("marquée")};
			Label = FString::Printf(TEXT("Brume   ‹ %s ›"), Names[Env ? Env->GetHaze() : 0]);
			break;
		}
		case ItemMinimap: Label = FString::Printf(TEXT("Minicarte   ‹ %s ›"), bMinimap ? TEXT("oui") : TEXT("non")); break;
		case ItemQuit: Label = TEXT("Quitter"); break;
		}
		const bool bSel = i == MenuIndex;
		if (bSel) DrawPanel(X + 12 * S, Y + (62 + i * 40) * S, W - 24 * S, 34 * S, 0.6f);
		DrawTextShadow(Label, bSel ? Accent : Ink, X + 28 * S, Y + (66 + i * 40) * S, GEngine->GetMediumFont(), S);
	}
	DrawTextShadow(TEXT("Souris : clic gauche / droit   ·   ↑ ↓ ← → Entrée"), Dim, X + 24 * S, Y + H - 4 * S, GEngine->GetSmallFont(), S * 1.1f);
}

void ASingaporeHUD::SetMenuOpen(bool bOpen)
{
	bMenuOpen = bOpen;
	APlayerController* PC = GetOwningPlayerController();
	if (!PC)
	{
		return;
	}
	PC->bShowMouseCursor = bOpen;
	PC->bEnableClickEvents = bOpen;
	if (bOpen)
	{
		// Jeu + interface : les touches du menu (Échap, flèches, Entrée) restent actives, et le
		// curseur ne disparaît pas quand on clique.
		FInputModeGameAndUI Mode;
		Mode.SetHideCursorDuringCapture(false);
		Mode.SetLockMouseToViewportBehavior(EMouseLockMode::LockAlways);
		PC->SetInputMode(Mode);
		int32 SX = 0, SY = 0;
		PC->GetViewportSize(SX, SY);
		PC->SetMouseLocation(SX / 2, SY / 2);
	}
	else
	{
		PC->SetInputMode(FInputModeGameOnly());
	}
}

void ASingaporeHUD::HandleMenuMouse(float X, float Y, float W, float S)
{
	APlayerController* PC = GetOwningPlayerController();
	float MX = 0.f, MY = 0.f;
	if (!PC || !PC->GetMousePosition(MX, MY))
	{
		return;
	}
	if (!PC->bShowMouseCursor)
	{
		SetMenuOpen(true); // menu ouvert par un autre chemin : rétablit le curseur
	}
	int32 Hover = INDEX_NONE;
	for (int32 i = 0; i < ItemCount; ++i)
	{
		const float RY = Y + (62 + i * 40) * S;
		if (MX >= X + 12 * S && MX <= X + W - 12 * S && MY >= RY && MY <= RY + 34 * S)
		{
			Hover = i;
		}
	}
	const bool bMoved = !FMath::IsNearlyEqual(MX, LastMouse.X) || !FMath::IsNearlyEqual(MY, LastMouse.Y);
	LastMouse = FVector2D(MX, MY);
	if (Hover == INDEX_NONE)
	{
		return;
	}
	if (bMoved) MenuIndex = Hover; // le clavier garde la main tant que la souris ne bouge pas
	if (PC->WasInputKeyJustPressed(EKeys::LeftMouseButton)) { MenuIndex = Hover; MenuValidate(); }
	else if (PC->WasInputKeyJustPressed(EKeys::RightMouseButton)) { MenuIndex = Hover; MenuChange(-1); }
	else if (PC->WasInputKeyJustPressed(EKeys::MouseScrollUp)) { MenuIndex = Hover; MenuChange(1); }
	else if (PC->WasInputKeyJustPressed(EKeys::MouseScrollDown)) { MenuIndex = Hover; MenuChange(-1); }
}

void ASingaporeHUD::MenuMove(int32 Delta)
{
	MenuIndex = (MenuIndex + Delta + ItemCount) % ItemCount;
}

void ASingaporeHUD::MenuChange(int32 Delta)
{
	ASingaporeFlightPawn* Pawn = Cast<ASingaporeFlightPawn>(GetOwningPawn());
	switch (MenuIndex)
	{
	case ItemTime: if (Pawn) Pawn->SetLocalTime(Pawn->GetLocalTime() + 0.5 * Delta); break;
	case ItemTimeLapse: if (Pawn) Pawn->SetTimeLapse(!Pawn->IsTimeLapse()); break;
	case ItemTraffic:
		for (TActorIterator<ASingaporeTraffic> It(GetWorld()); It; ++It) It->SetDensity(It->GetDensity() + 0.25f * Delta);
		break;
	case ItemClipping: if (ASingaporeEnvironment* Env = ASingaporeEnvironment::Find(this)) Env->ToggleClipping(); break;
	case ItemHaze: if (ASingaporeEnvironment* Env = ASingaporeEnvironment::Find(this)) Env->SetHaze(Env->GetHaze() + Delta); break;
	case ItemMinimap: bMinimap = !bMinimap; break;
	default: break;
	}
}

void ASingaporeHUD::MenuValidate()
{
	switch (MenuIndex)
	{
	case ItemResume: SetMenuOpen(false); break;
	case ItemQuit: UKismetSystemLibrary::QuitGame(this, GetOwningPlayerController(), EQuitPreference::Quit, false); break;
	default: MenuChange(1); break;
	}
}
