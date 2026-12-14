#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "SingaporeHUD.generated.h"

/**
 * Interface (SPEC §4c, jalon 10) dessinée au Canvas : quartier, heure, vitesse, altitude,
 * minicarte (côte, routes construites, MRT), aide F1, menu pause (Échap) et crédits des
 * données ouvertes. Les crédits Google restent affichés par Cesium, en permanence.
 */
UCLASS()
class SINGAPORERTX_API ASingaporeHUD : public AHUD
{
	GENERATED_BODY()

public:
	virtual void DrawHUD() override;

	bool IsMenuOpen() const { return bMenuOpen; }
	void ToggleMenu() { SetMenuOpen(!bMenuOpen); }
	/** Ouvre ou ferme le menu ; ouvert, le curseur de la souris est visible et cliquable. */
	void SetMenuOpen(bool bOpen);
	void ToggleHelp() { bHelp = !bHelp; }
	void ToggleMinimap() { bMinimap = !bMinimap; }
	void ToggleInterface() { bHidden = !bHidden; }
	void ZoomMap(int32 Delta) { MapRadiusM = FMath::Clamp(MapRadiusM * (Delta > 0 ? 1.5 : 1.0 / 1.5), 300.0, 12000.0); }

	/** Navigation dans le menu : haut/bas, gauche/droite, validation. */
	void MenuMove(int32 Delta);
	void MenuChange(int32 Delta);
	void MenuValidate();

private:
	bool bMenuOpen = false;
	bool bHelp = false;
	bool bMinimap = true;
	bool bHidden = false;
	int32 MenuIndex = 0;
	/** Souris dans le menu : survol = sélection, clic gauche = suivant / valider, clic droit = précédent. */
	void HandleMenuMouse(float X, float Y, float W, float S);
	double MapRadiusM = 1500.0;
	FVector2D LastMouse = FVector2D(-1.0, -1.0);
	FString CachedArea;
	double AreaTimer = 0.0;

	void DrawStatus();
	void DrawMinimap();
	void DrawCredits();
	void DrawHelp();
	void DrawMenu();
	void DrawPanel(float X, float Y, float W, float H, float Alpha = 0.55f);
	void DrawTextShadow(const FString& Text, const FLinearColor& Colour, float X, float Y, UFont* Font, float Scale = 1.f);
};
