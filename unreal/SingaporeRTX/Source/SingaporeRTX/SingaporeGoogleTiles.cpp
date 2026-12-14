#include "SingaporeGoogleTiles.h"
#include "SingaporeRTX.h"

#include "Containers/Ticker.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "UObject/ObjectSaveContext.h"

FString ASingaporeGoogleTiles::ReadLocalIonToken()
{
	const FString Path = FPaths::Combine(FPaths::ProjectConfigDir(), TEXT("Secrets.local.ini"));
	TArray<FString> Lines;
	if (!FFileHelper::LoadFileToStringArray(Lines, *Path))
	{
		return FString();
	}

	static const FString Key = TEXT("IonAccessToken=");
	for (const FString& Raw : Lines)
	{
		const FString Line = Raw.TrimStartAndEnd();
		if (Line.StartsWith(Key))
		{
			return Line.RightChop(Key.Len()).TrimStartAndEnd();
		}
	}
	return FString();
}

void ASingaporeGoogleTiles::ApplyLocalToken()
{
	if (GetTilesetSource() != ETilesetSource::FromCesiumIon)
	{
		SetTilesetSource(ETilesetSource::FromCesiumIon);
	}
	if (GetIonAssetID() != GoogleTilesAssetId)
	{
		SetIonAssetID(GoogleTilesAssetId);
	}

	const FString Token = ReadLocalIonToken();
	if (Token.IsEmpty())
	{
		UE_LOG(LogSingapore, Warning,
			TEXT("Token Cesium ion absent : renseigne IonAccessToken dans Config/Secrets.local.ini"));
		return;
	}
	if (GetIonAccessToken() != Token)
	{
		SetIonAccessToken(Token);
	}
}

void ASingaporeGoogleTiles::PostLoad()
{
	Super::PostLoad();
	if (!HasAnyFlags(RF_ClassDefaultObject | RF_ArchetypeObject))
	{
		ApplyLocalToken();
	}
}

void ASingaporeGoogleTiles::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	ApplyLocalToken();
}

void ASingaporeGoogleTiles::BeginPlay()
{
	ApplyLocalToken();

	// Réglages de streaming pour une ville dense vue de la rue (docs/BUGS.md, groupe A).
	// Les valeurs par défaut de Cesium visent un globe : tuile hors champ = tuile oubliée, cache
	// de 256 Mo, donc chaque mouvement de tête rechargeait la scène.
	// - Hors champ, les tuiles restent sélectionnées à précision réduite au lieu d'être jetées.
	// - Le cache garde les tuiles détaillées en mémoire quand on regarde ailleurs.
	// - Plus de chargements en parallèle pour remplir un lieu plus vite.
	int32 CacheMB = 2048, Loads = 40;
	double CulledSse = 16.0; // = précision à l'écran : demi-tour mesuré à 0,7 % de pixels changés (17,5 % avant)
	FParse::Value(FCommandLine::Get(), TEXT("TileCacheMB="), CacheMB);
	FParse::Value(FCommandLine::Get(), TEXT("TileLoads="), Loads);
	FParse::Value(FCommandLine::Get(), TEXT("CulledSSE="), CulledSse);
	double Sse = 16.0; // précision à l'écran (défaut Cesium) ; -TileSSE= pour comparer
	FParse::Value(FCommandLine::Get(), TEXT("TileSSE="), Sse);
	MaximumScreenSpaceError = Sse;
	MaximumCachedBytes = static_cast<int64>(CacheMB) * 1024 * 1024;
	MaximumSimultaneousTileLoads = Loads;
	LoadingDescendantLimit = 40;
	EnforceCulledScreenSpaceError = CulledSse > 0.0;
	CulledScreenSpaceError = FMath::Max(CulledSse, 1.0);
	UE_LOG(LogSingapore, Display, TEXT("Tuiles : cache %d Mo, %d chargements parallèles, précision %.0f, hors champ %.0f"),
		CacheMB, Loads, Sse, CulledSse);

	Super::BeginPlay();
}

void ASingaporeGoogleTiles::PreSave(FObjectPreSaveContext SaveContext)
{
	// Ne jamais écrire le token dans le .umap (SPEC §3).
	const bool bHadToken = !GetIonAccessToken().IsEmpty();
	if (bHadToken)
	{
		SetIonAccessToken(FString());
	}

	Super::PreSave(SaveContext);

	if (bHadToken && !SaveContext.IsCooking())
	{
		TWeakObjectPtr<ASingaporeGoogleTiles> WeakThis(this);
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda(
			[WeakThis](float)
			{
				if (WeakThis.IsValid())
				{
					WeakThis->ApplyLocalToken();
				}
				return false; // une seule fois
			}));
	}
}
