#include "SingaporeEnvironment.h"
#include "SingaporeAstronomy.h"
#include "SingaporeData.h"
#include "SingaporeStreetLayer.h"
#include "SingaporeRTX.h"

#include "Cesium3DTileset.h"
#include "CesiumCartographicPolygon.h"
#include "CesiumGeoreference.h"
#include "CesiumPolygonRasterOverlay.h"
#include "CesiumSunSky.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Engine/ExponentialHeightFog.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Materials/MaterialInstanceDynamic.h"

namespace
{
	constexpr double MetersPerDegLat = 110574.0;
	constexpr double MetersPerDegLon = 111290.0; // à 1,3° N

	// Origine de la géoréférence (setup_level.py) : sert aussi de lieu d'observation du ciel.
	constexpr double SkyLongitude = 103.8510;
	constexpr double SkyLatitude = 1.2840;
	constexpr double TimeZone = 8.0;

	const TCHAR* NightMaterialName = TEXT("PP_SingaporeNight");

	/** Décale un point (lon, lat) de DistanceM mètres au cap BearingDeg. */
	FVector2D Offset(double Lon, double Lat, double BearingDeg, double DistanceM)
	{
		const double B = FMath::DegreesToRadians(BearingDeg);
		return FVector2D(Lon + DistanceM * FMath::Sin(B) / MetersPerDegLon, Lat + DistanceM * FMath::Cos(B) / MetersPerDegLat);
	}

	double SmoothStep(double Edge0, double Edge1, double X)
	{
		const double T = FMath::Clamp((X - Edge0) / (Edge1 - Edge0), 0.0, 1.0);
		return T * T * (3.0 - 2.0 * T);
	}

	/**
	 * Éclairages des monuments (SPEC §4c). Coordonnées approximatives (cartes publiques) ;
	 * les hauteurs sont relatives au premier obstacle trouvé par le rayon (sol, toit ou SkyPark).
	 */
	TArray<FSingaporeMonumentLight> BuildMonumentLights()
	{
		TArray<FSingaporeMonumentLight> Lights;
		const FLinearColor Warm(1.0f, 0.86f, 0.68f);
		const FLinearColor Cool(0.72f, 0.82f, 1.0f);

		// Marina Bay Sands : trois tours alignées au cap 27°, éclairées depuis la baie, et le SkyPark.
		const FVector2D Mbs(103.8606, 1.2835);
		for (int32 i = -1; i <= 1; ++i)
		{
			const FVector2D Tower = Offset(Mbs.X, Mbs.Y, 27.0, 90.0 * i);
			const FVector2D Base = Offset(Tower.X, Tower.Y, 297.0, 75.0);
			Lights.Add({TEXT("Marina Bay Sands"), Base.X, Base.Y, 3.0, Warm, 150000.0, 450.0, true, Tower.X, Tower.Y, 120.0, 18.0});
			Lights.Add({TEXT("SkyPark"), Tower.X, Tower.Y, 5.0, Cool, 15000.0, 70.0, false});
		}

		// Supertree Grove : couronnes violettes, roses et bleues.
		const FVector2D Grove(103.8640, 1.2817);
		const FLinearColor GroveColors[3] = {FLinearColor(0.75f, 0.2f, 1.0f), FLinearColor(1.0f, 0.3f, 0.65f), FLinearColor(0.3f, 0.45f, 1.0f)};
		for (int32 i = 0; i < 9; ++i)
		{
			const FVector2D P = i == 0 ? Grove : Offset(Grove.X, Grove.Y, 45.0 * i, 45.0);
			Lights.Add({TEXT("Supertree Grove"), P.X, P.Y, 2.0, GroveColors[i % 3], 8000.0, 40.0, false});
		}

		// ArtScience Museum : quatre projecteurs rosés vers la « fleur ».
		const FVector2D Asm(103.85929, 1.28629);
		for (int32 i = 0; i < 4; ++i)
		{
			const FVector2D P = Offset(Asm.X, Asm.Y, 45.0 + 90.0 * i, 50.0);
			Lights.Add({TEXT("ArtScience Museum"), P.X, P.Y, 2.0, FLinearColor(1.0f, 0.72f, 0.85f), 40000.0, 160.0, true, Asm.X, Asm.Y, 25.0, 30.0});
		}

		// Helix Bridge : LED rouges et vertes le long du tablier.
		for (int32 i = 0; i < 6; ++i)
		{
			const double T = i / 5.0;
			const double Lon = FMath::Lerp(103.86055, 103.86020, T);
			const double Lat = FMath::Lerp(1.28765, 1.28990, T);
			const FLinearColor Led = (i % 2) ? FLinearColor(0.3f, 1.0f, 0.4f) : FLinearColor(1.0f, 0.25f, 0.2f);
			Lights.Add({TEXT("Helix Bridge"), Lon, Lat, 6.0, Led, 3000.0, 30.0, false});
		}

		// Merlion : projecteur blanc depuis la baie, face à la statue.
		const FVector2D Merlion(103.85445, 1.28680);
		const FVector2D MerlionSpot = Offset(Merlion.X, Merlion.Y, 90.0, 25.0);
		Lights.Add({TEXT("Merlion"), MerlionSpot.X, MerlionSpot.Y, 3.0, FLinearColor(1.0f, 0.97f, 0.92f), 40000.0, 100.0, true, Merlion.X, Merlion.Y, 6.0, 25.0});

		// Singapore Flyer : trois projecteurs bleus vers la roue.
		const FVector2D Flyer(103.86310, 1.28930);
		for (int32 i = 0; i < 3; ++i)
		{
			const FVector2D P = Offset(Flyer.X, Flyer.Y, 120.0 * i, 40.0);
			Lights.Add({TEXT("Singapore Flyer"), P.X, P.Y, 2.0, FLinearColor(0.5f, 0.7f, 1.0f), 200000.0, 300.0, true, Flyer.X, Flyer.Y, 100.0, 16.0});
		}

		// Esplanade : lumière ambrée sur les « durians ».
		const FVector2D Esplanade(103.85560, 1.28980);
		for (int32 i = 0; i < 4; ++i)
		{
			const FVector2D P = Offset(Esplanade.X, Esplanade.Y, 45.0 + 90.0 * i, 70.0);
			Lights.Add({TEXT("Esplanade"), P.X, P.Y, 2.0, FLinearColor(1.0f, 0.7f, 0.4f), 40000.0, 200.0, true, Esplanade.X, Esplanade.Y, 20.0, 35.0});
		}
		return Lights;
	}

	const TArray<FSingaporeMonumentLight>& MonumentLightTable()
	{
		static const TArray<FSingaporeMonumentLight> Table = BuildMonumentLights();
		return Table;
	}
}

ASingaporeEnvironment::ASingaporeEnvironment()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent = Root;

	// Lune : deuxième lumière d'atmosphère (le soleil Cesium est l'indice 0).
	Moon = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Moon"));
	Moon->SetupAttachment(Root);
	Moon->SetMobility(EComponentMobility::Movable);
	Moon->SetAtmosphereSunLight(true);
	Moon->SetAtmosphereSunLightIndex(1);
	Moon->SetLightColor(FLinearColor(0.78f, 0.84f, 1.0f));
	Moon->SetLightSourceAngle(0.53f);
	Moon->SetAtmosphereSunDiskColorScale(FLinearColor(0.004f, 0.004f, 0.004f));
	Moon->SetIntensity(0.0f);
	Moon->SetCastShadows(true);
}

ASingaporeEnvironment* ASingaporeEnvironment::Find(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	if (World)
	{
		for (TActorIterator<ASingaporeEnvironment> It(World); It; ++It)
		{
			return *It;
		}
	}
	return nullptr;
}

void ASingaporeEnvironment::BeginPlay()
{
	Super::BeginPlay();

	for (TActorIterator<AExponentialHeightFog> It(GetWorld()); It; ++It)
	{
		Fog = *It;
		DayFogColor = Fog->GetComponent()->FogInscatteringLuminance;
		DayFogDensity = Fog->GetComponent()->FogDensity;
		DayFogStart = Fog->GetComponent()->StartDistance;
		bFogCaptured = true;
		break;
	}
	// Brume légère par défaut (demande du joueur : « un peu plus de fog, léger ») ; -Haze=0 pour l'ancienne.
	int32 HazeArg = 1;
	FParse::Value(FCommandLine::Get(), TEXT("Haze="), HazeArg);
	SetHaze(HazeArg);

	MonumentPlaced.Init(false, MonumentLightTable().Num());
	SetupPostProcess();
	if (!SingaporeData::IsAvailable())
	{
		SetupClippingTest(); // sans données ouvertes, seul le polygone de test fait main reste
	}
}

ACesiumGeoreference* ASingaporeEnvironment::GetGeoreference() const
{
	return ACesiumGeoreference::GetDefaultGeoreference(this);
}

ACesiumSunSky* ASingaporeEnvironment::GetSunSky() const
{
	for (TActorIterator<ACesiumSunSky> It(GetWorld()); It; ++It)
	{
		return *It;
	}
	return nullptr;
}

FVector ASingaporeEnvironment::EnuToUnreal(const FVector& EastNorthUp) const
{
	const ACesiumGeoreference* Georeference = GetGeoreference();
	if (!Georeference)
	{
		return FVector(EastNorthUp.X, -EastNorthUp.Y, EastNorthUp.Z);
	}
	FMatrix EastSouthUp = Georeference->ComputeEastSouthUpToUnrealTransformation(FVector::ZeroVector);
	EastSouthUp.RemoveScaling();
	EastSouthUp.SetOrigin(FVector::ZeroVector);
	return EastSouthUp.TransformVector(FVector(EastNorthUp.X, -EastNorthUp.Y, EastNorthUp.Z)).GetSafeNormal();
}

// ---------------------------------------------------------------------------
// Post-process de nuit : fenêtres procédurales et étoiles
// ---------------------------------------------------------------------------

void ASingaporeEnvironment::SetupPostProcess()
{
	for (TActorIterator<APostProcessVolume> It(GetWorld()); It; ++It)
	{
		for (FWeightedBlendable& Blendable : It->Settings.WeightedBlendables.Array)
		{
			UMaterialInterface* Material = Cast<UMaterialInterface>(Blendable.Object);
			if (Material && Material->GetName() == NightMaterialName)
			{
				NightMaterial = UMaterialInstanceDynamic::Create(Material, this);
				Blendable.Object = NightMaterial;
				UE_LOG(LogSingapore, Display, TEXT("Nuit : matériau %s actif"), NightMaterialName);
				return;
			}
		}
	}
	UE_LOG(LogSingapore, Warning, TEXT("Nuit : %s absent du post-process (relancer tools/setup-level.ps1)"), NightMaterialName);
}

// ---------------------------------------------------------------------------
// Clipping : test sur un polygone fait main (jalon 3), touche C
// ---------------------------------------------------------------------------

void ASingaporeEnvironment::SetupClippingTest()
{
	ACesium3DTileset* Tileset = nullptr;
	for (TActorIterator<ACesium3DTileset> It(GetWorld()); It; ++It)
	{
		Tileset = *It;
		break;
	}
	if (!Tileset)
	{
		return;
	}

	// Rectangle de 80 × 50 m sur l'eau de Marina Bay, entre le spawn et MBS : la découpe
	// laisse voir le vide sous les tuiles, ce qui rend le test évident. Aucune donnée des tuiles.
	const double Lon = 103.8580, Lat = 1.2845;
	const double HalfLon = 40.0 / MetersPerDegLon, HalfLat = 25.0 / MetersPerDegLat;
	const TArray<FVector> Points = {
		FVector(Lon - HalfLon, Lat - HalfLat, 0.0), FVector(Lon + HalfLon, Lat - HalfLat, 0.0),
		FVector(Lon + HalfLon, Lat + HalfLat, 0.0), FVector(Lon - HalfLon, Lat + HalfLat, 0.0)};

	FActorSpawnParameters Params;
	Params.Name = TEXT("ClippingTestPolygon");
	ClippingPolygon = GetWorld()->SpawnActor<ACesiumCartographicPolygon>(Params);
	if (!ClippingPolygon)
	{
		return;
	}
	ClippingPolygon->SetPolygonPoints(ECesiumCoordinateReferenceSystem::LongitudeLatitudeHeight, Points);

	ClippingOverlay = NewObject<UCesiumPolygonRasterOverlay>(Tileset, TEXT("ClippingOverlay"));
	ClippingOverlay->Polygons.Add(ClippingPolygon.Get());
	ClippingOverlay->ExcludeSelectedTiles = false; // SPEC §4f : seulement pour les zones entièrement remplacées
	ClippingOverlay->bAutoActivate = false;
	ClippingOverlay->RegisterComponent();
}

bool ASingaporeEnvironment::ToggleClipping()
{
	if (ASingaporeStreetLayer* Street = ASingaporeStreetLayer::Find(this))
	{
		if (Street->GetWorldData())
		{
			bStreetClipping = !bStreetClipping;
			Street->SetClippingEnabled(bStreetClipping);
			UE_LOG(LogSingapore, Display, TEXT("Clipping de la couche rue %s"), bStreetClipping ? TEXT("activé") : TEXT("coupé"));
			return bStreetClipping;
		}
	}
	if (!ClippingOverlay)
	{
		return false;
	}
	bClippingEnabled = !bClippingEnabled;
	if (bClippingEnabled)
	{
		ClippingOverlay->Activate(true);
	}
	else
	{
		ClippingOverlay->Deactivate();
	}
	UE_LOG(LogSingapore, Display, TEXT("Clipping %s"), bClippingEnabled ? TEXT("activé") : TEXT("coupé"));
	return bClippingEnabled;
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

void ASingaporeEnvironment::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	UpdateSunAndNight();
	UpdateMoon();
	UpdateFog();
	UpdateMonuments(DeltaSeconds);
}

void ASingaporeEnvironment::UpdateSunAndNight()
{
	ACesiumSunSky* Sun = GetSunSky();
	if (!Sun || !Sun->DirectionalLight)
	{
		return;
	}
	const FVector Up = EnuToUnreal(FVector::UpVector);
	const FVector ToSun = -Sun->DirectionalLight->GetForwardVector();
	SunAltitudeDeg = FMath::RadiansToDegrees(FMath::Asin(FMath::Clamp(FVector::DotProduct(ToSun, Up), -1.0, 1.0)));
	NightFactor = SmoothStep(4.0, -6.0, SunAltitudeDeg);

	// Sous l'horizon, Cesium laisse le soleil à pleine intensité : il éclaire alors le brouillard
	// volumétrique et Lumen « par en dessous ». On l'éteint progressivement au crépuscule.
	if (DaySunLux <= 0.0)
	{
		DaySunLux = Sun->DirectionalLight->Intensity;
	}
	const float SunScale = static_cast<float>(SmoothStep(-4.0, 1.0, SunAltitudeDeg));
	Sun->DirectionalLight->SetIntensity(static_cast<float>(DaySunLux) * SunScale);
	Sun->DirectionalLight->SetVisibility(SunScale > 0.0f);

	if (NightMaterial)
	{
		const double D = SingaporeAstronomy::DaysSinceJ2000(Sun->Year, Sun->Month, Sun->Day, Sun->SolarTime, TimeZone);
		const double Lst = FMath::DegreesToRadians(SingaporeAstronomy::LocalSiderealDeg(D, SkyLongitude));
		const double LatRad = FMath::DegreesToRadians(SkyLatitude);
		const FVector Pole = EnuToUnreal(FVector(0.0, FMath::Cos(LatRad), FMath::Sin(LatRad)));

		double GroundZ = GroundHeightM * 100.0;
		if (const ACesiumGeoreference* Georeference = GetGeoreference())
		{
			GroundZ = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(SkyLongitude, SkyLatitude, GroundHeightM)).Z;
		}

		NightMaterial->SetScalarParameterValue(TEXT("NightFactor"), static_cast<float>(NightFactor));
		NightMaterial->SetScalarParameterValue(TEXT("WindowIntensity"), static_cast<float>(WindowIntensity));
		NightMaterial->SetScalarParameterValue(TEXT("StarIntensity"), static_cast<float>(StarIntensity));
		NightMaterial->SetScalarParameterValue(TEXT("CityAmbient"), static_cast<float>(CityAmbient));
		NightMaterial->SetScalarParameterValue(TEXT("GroundZ"), static_cast<float>(GroundZ));
		NightMaterial->SetScalarParameterValue(TEXT("StarAngle"), static_cast<float>(Lst));
		NightMaterial->SetVectorParameterValue(TEXT("StarAxis"), FLinearColor(Pole));
	}
}

void ASingaporeEnvironment::UpdateMoon()
{
	const ACesiumSunSky* Sun = GetSunSky();
	if (!Sun || !Moon)
	{
		return;
	}
	const double D = SingaporeAstronomy::DaysSinceJ2000(Sun->Year, Sun->Month, Sun->Day, Sun->SolarTime, TimeZone);
	const SingaporeAstronomy::FMoonState State = SingaporeAstronomy::ComputeMoon(D, SkyLatitude, SkyLongitude);

	const double Alt = FMath::DegreesToRadians(State.AltitudeDeg);
	const double Az = FMath::DegreesToRadians(State.AzimuthDeg);
	const FVector ToMoon = EnuToUnreal(FVector(FMath::Cos(Alt) * FMath::Sin(Az), FMath::Cos(Alt) * FMath::Cos(Az), FMath::Sin(Alt)));
	Moon->SetWorldRotation((-ToMoon).Rotation());

	const double Lux = FullMoonLux * State.Illumination * SmoothStep(-1.0, 5.0, State.AltitudeDeg);
	Moon->SetIntensity(static_cast<float>(Lux));
	Moon->SetVisibility(State.AltitudeDeg > -2.0);
}

void ASingaporeEnvironment::SetHaze(int32 Level)
{
	Haze = (Level % 3 + 3) % 3;
	if (!Fog || !bFogCaptured)
	{
		return;
	}
	// Brume tropicale : rien dans les 400 premiers mètres (la rue reste nette), puis un voile qui
	// estompe le lointain, là où les tuiles sont les plus grossières. Purement visuel : Cesium choisit
	// ses tuiles par erreur à l'écran, le brouillard ne change pas ce qui est chargé (docs/BUGS.md, S11).
	static const float Density[] = {1.f, 2.5f, 5.f};
	UExponentialHeightFogComponent* C = Fog->GetComponent();
	C->SetFogDensity(DayFogDensity * Density[Haze]);
	C->SetStartDistance(Haze == 0 ? DayFogStart : 40000.f);
}

void ASingaporeEnvironment::UpdateFog()
{
	if (!Fog || !bFogCaptured)
	{
		return;
	}
	// Lueur urbaine orangée (sodium et LED) dans la brume la nuit.
	const FLinearColor CityGlow(0.0022f, 0.0014f, 0.0008f); // lueur orangée de la ville, discrète
	Fog->GetComponent()->SetFogInscatteringColor(FMath::Lerp(DayFogColor, CityGlow, static_cast<float>(NightFactor)));


}

// ---------------------------------------------------------------------------
// Monuments éclairés
// ---------------------------------------------------------------------------

void ASingaporeEnvironment::UpdateMonuments(float DeltaSeconds)
{
	MonumentRetryTimer -= DeltaSeconds;
	if (MonumentRetryTimer <= 0.0 && MonumentPlaced.Contains(false))
	{
		MonumentRetryTimer = 2.0;
		PlaceMonumentLights();
	}

	const bool bOn = NightFactor > 0.02;
	for (int32 i = 0; i < MonumentLights.Num(); ++i)
	{
		MonumentLights[i]->SetVisibility(bOn);
		MonumentLights[i]->SetIntensity(MonumentBaseCandelas[i] * static_cast<float>(NightFactor));
	}
}

void ASingaporeEnvironment::PlaceMonumentLights()
{
	const ACesiumGeoreference* Georeference = GetGeoreference();
	if (!Georeference)
	{
		return;
	}
	const TArray<FSingaporeMonumentLight>& Table = MonumentLightTable();
	FCollisionQueryParams Query(SCENE_QUERY_STAT(SingaporeMonument), true);

	for (int32 i = 0; i < Table.Num(); ++i)
	{
		if (MonumentPlaced[i])
		{
			continue;
		}
		const FSingaporeMonumentLight& Def = Table[i];
		const FVector Top = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(Def.Longitude, Def.Latitude, 700.0));
		const FVector Bottom = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(Def.Longitude, Def.Latitude, -60.0));
		FHitResult Hit;
		if (!GetWorld()->LineTraceSingleByChannel(Hit, Top, Bottom, ECC_Visibility, Query))
		{
			continue; // tuiles pas encore chargées ici
		}

		const double GroundH = Georeference->TransformUnrealPositionToLongitudeLatitudeHeight(Hit.ImpactPoint).Z;
		const FVector Position = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(
			FVector(Def.Longitude, Def.Latitude, GroundH + Def.HeightAboveGroundM));

		ULocalLightComponent* Light = nullptr;
		if (Def.bSpot)
		{
			USpotLightComponent* Spot = NewObject<USpotLightComponent>(this);
			Spot->SetOuterConeAngle(static_cast<float>(Def.ConeDeg));
			Spot->SetInnerConeAngle(static_cast<float>(Def.ConeDeg * 0.6));
			const FVector Target = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(
				FVector(Def.TargetLongitude, Def.TargetLatitude, GroundH + Def.TargetHeightAboveGroundM));
			Spot->SetWorldLocationAndRotation(Position, (Target - Position).Rotation());
			Light = Spot;
		}
		else
		{
			UPointLightComponent* Point = NewObject<UPointLightComponent>(this);
			Point->SetWorldLocation(Position);
			Light = Point;
		}

		Light->SetMobility(EComponentMobility::Movable);
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetLightColor(Def.Color);
		Light->SetAttenuationRadius(static_cast<float>(Def.RadiusM * 100.0));
		Light->SetCastShadows(true);
		Light->SetVolumetricScatteringIntensity(0.4f);
		Light->SetIntensity(0.0f);
		Light->RegisterComponent();
		MonumentLights.Add(Light);
		MonumentBaseCandelas.Add(static_cast<float>(Def.Candelas));
		MonumentPlaced[i] = true;

		UE_LOG(LogSingapore, Verbose, TEXT("Monument : %s placé (sol %.1f m)"), Def.Monument, GroundH);
	}
}
