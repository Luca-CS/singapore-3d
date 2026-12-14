#pragma once

#include "CoreMinimal.h"
#include "Cesium3DTileset.h"
#include "SingaporeGoogleTiles.generated.h"

/**
 * Tuiles Google Photorealistic 3D (Cesium ion, asset 2275207).
 *
 * Le token Cesium ion est lu dans Config/Secrets.local.ini (ignoré par git) et n'est
 * jamais enregistré dans le niveau : il est retiré juste avant chaque sauvegarde,
 * puis réappliqué au tick suivant.
 */
UCLASS()
class SINGAPORERTX_API ASingaporeGoogleTiles : public ACesium3DTileset
{
	GENERATED_BODY()

public:
	static constexpr int64 GoogleTilesAssetId = 2275207;

	/** Contenu de IonAccessToken dans Config/Secrets.local.ini, ou chaîne vide. */
	static FString ReadLocalIonToken();

	virtual void PostLoad() override;

protected:
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void PreSave(FObjectPreSaveContext SaveContext) override;

private:
	void ApplyLocalToken();
};
