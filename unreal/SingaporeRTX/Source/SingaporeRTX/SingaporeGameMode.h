#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "SingaporeGameMode.generated.h"

UCLASS()
class SINGAPORERTX_API ASingaporeGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	ASingaporeGameMode();

	virtual void StartPlay() override;
};
