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
