#include "SingaporeGameMode.h"
#include "SingaporeFlightPawn.h"

ASingaporeGameMode::ASingaporeGameMode()
{
	DefaultPawnClass = ASingaporeFlightPawn::StaticClass();
}
