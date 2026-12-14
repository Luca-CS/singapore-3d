#include "SingaporeGameMode.h"
#include "SingaporeEnvironment.h"
#include "SingaporeFlightPawn.h"
#include "SingaporeHUD.h"
#include "SingaporeStreetLayer.h"
#include "SingaporeTraffic.h"

#include "Engine/World.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

ASingaporeGameMode::ASingaporeGameMode()
{
	DefaultPawnClass = ASingaporeFlightPawn::StaticClass();
	HUDClass = ASingaporeHUD::StaticClass();
}

void ASingaporeGameMode::StartPlay()
{
	// L'environnement jour/nuit vit avec la partie : rien à poser à la main dans le niveau.
	if (!ASingaporeEnvironment::Find(this))
	{
		FActorSpawnParameters Params;
		Params.Name = TEXT("SingaporeEnvironment");
		GetWorld()->SpawnActor<ASingaporeEnvironment>(Params);
	}
	// Couche rue et vie urbaine (SPEC §4b, §4d) : désactivables par la ligne de commande
	// (-NoStreet, -NoTraffic) pour comparer avec les tuiles seules.
	if (!FParse::Param(FCommandLine::Get(), TEXT("NoStreet")) && !ASingaporeStreetLayer::Find(this))
	{
		FActorSpawnParameters Params;
		Params.Name = TEXT("SingaporeStreetLayer");
		GetWorld()->SpawnActor<ASingaporeStreetLayer>(Params);
		if (!FParse::Param(FCommandLine::Get(), TEXT("NoTraffic")))
		{
			FActorSpawnParameters TrafficParams;
			TrafficParams.Name = TEXT("SingaporeTraffic");
			GetWorld()->SpawnActor<ASingaporeTraffic>(TrafficParams);
		}
	}
	Super::StartPlay();
}
