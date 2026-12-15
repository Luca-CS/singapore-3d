#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "SingaporeEnvironment.generated.h"

class ACesiumCartographicPolygon;
class ACesiumGeoreference;
class ACesiumSunSky;
class AExponentialHeightFog;
class ULocalLightComponent;
class UCesiumPolygonRasterOverlay;
class UDirectionalLightComponent;
class UMaterialInstanceDynamic;

/** Un éclairage de monument (SPEC §4c), placé au sol par traçage de rayon une fois les tuiles chargées. */
struct FSingaporeMonumentLight
{
	const TCHAR* Monument;
	double Longitude;
	double Latitude;
	double HeightAboveGroundM;   // hauteur de la lumière au-dessus du sol trouvé
	FLinearColor Color;
	double Candelas;
	double RadiusM;              // rayon d'atténuation
	bool bSpot;                  // projecteur orienté vers la cible, sinon lumière ponctuelle
	double TargetLongitude = 0.0;
	double TargetLatitude = 0.0;
	double TargetHeightAboveGroundM = 0.0;
	double ConeDeg = 25.0;
};

/**
 * Environnement jour/nuit (jalon 3) : lune réelle, brume urbaine la nuit, monuments éclairés,
 * fenêtres procédurales et étoiles (matériau de post-process PP_SingaporeNight),
 * et test de clipping des tuiles sur un polygone fait main (touche C).
 * Créé par ASingaporeGameMode au début de la partie.
 */
UCLASS()
class SINGAPORERTX_API ASingaporeEnvironment : public AActor
{
	GENERATED_BODY()

public:
	ASingaporeEnvironment();

	virtual void Tick(float DeltaSeconds) override;

	static ASingaporeEnvironment* Find(const UObject* WorldContext);

	/** 0 en plein jour, 1 la nuit (soleil 6° sous l'horizon). */
	double GetNightFactor() const { return NightFactor; }
	bool IsClippingEnabled() const { return bStreetClipping; }
	/** Brume : 0 = celle du niveau, 1 = légère, 2 = marquée (menu Échap, -Haze=). */
	int32 GetHaze() const { return Haze; }
	void SetHaze(int32 Level);

	/** Touche C : couper ou remettre le clipping (SPEC §4f). Renvoie le nouvel état. */
	bool ToggleClipping();

	/** Intensité des fenêtres, pour le réglage fin et le menu pause. */
	UPROPERTY(EditAnywhere, Category = "Night")
	double WindowIntensity = 1.2;

	/** Lueur de la ville sur les tuiles la nuit (post-process, × couleur de base). */
	UPROPERTY(EditAnywhere, Category = "Night")
	double CityAmbient = 0.25;

	UPROPERTY(EditAnywhere, Category = "Night")
	double StarIntensity = 0.5;

	/** Éclairement de la pleine lune, en lux (réel : ~0,25 ; rehaussé pour la lisibilité). */
	UPROPERTY(EditAnywhere, Category = "Night")
	double FullMoonLux = 1.5;

	/** Altitude ellipsoïdale du sol de référence (quais, géoïde) pour les fenêtres, en m. */
	UPROPERTY(EditAnywhere, Category = "Night")
	double GroundHeightM = 12.0;

protected:
	virtual void BeginPlay() override;

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UDirectionalLightComponent> Moon;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> NightMaterial;

	UPROPERTY(Transient)
	TArray<TObjectPtr<ULocalLightComponent>> MonumentLights;

	UPROPERTY(Transient)
	TObjectPtr<AExponentialHeightFog> Fog;

	UPROPERTY(Transient)
	TObjectPtr<ACesiumCartographicPolygon> ClippingPolygon;

	UPROPERTY(Transient)
	TObjectPtr<UCesiumPolygonRasterOverlay> ClippingOverlay;

	void SetupPostProcess();
	void SetupClippingTest();
	void UpdateSunAndNight();
	void UpdateMoon();
	void UpdateFog();
	void UpdateMonuments(float DeltaSeconds);
	void PlaceMonumentLights();

	ACesiumGeoreference* GetGeoreference() const;
	ACesiumSunSky* GetSunSky() const;
	FVector EnuToUnreal(const FVector& EastNorthUp) const;

	double NightFactor = 0.0;
	double DaySunLux = 0.0;
	double SunAltitudeDeg = 0.0;
	FLinearColor DayFogColor = FLinearColor::Black;
	bool bFogCaptured = false;
	int32 Haze = 0;
	float DayFogDensity = 0.02f;
	float DayFogStart = 0.f;
	TArray<bool> MonumentPlaced;
	TArray<float> MonumentBaseCandelas;
	double MonumentRetryTimer = 0.0;
	bool bClippingEnabled = false;
	bool bStreetClipping = true;
};
