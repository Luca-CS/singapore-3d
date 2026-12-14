#include "SingaporeFlightPawn.h"
#include "SingaporeRTX.h"
#include "SingaporeEnvironment.h"
#include "SingaporeHUD.h"
#include "RHI.h"
#include "SingaporeStreetLayer.h"
#include "SingaporeViewpoints.h"

#include "Camera/CameraComponent.h"
#include "Cesium3DTileset.h"
#include "CesiumGeoreference.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "PipelineStateCache.h"
#include "ShaderCompiler.h"
#include "CesiumSunSky.h"
#include "Components/SphereComponent.h"
#include "EngineUtils.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "Engine/Engine.h"
#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "UnrealClient.h"
#include "UObject/UObjectGlobals.h"

namespace
{
	constexpr double CmPerMeter = 100.0;
	constexpr double SphereRadiusCm = 100.0;
	constexpr double SingaporeTimeZone = 8.0;

	UInputAction* MakeAction(UObject* Outer, const TCHAR* Name, EInputActionValueType Type)
	{
		UInputAction* Action = NewObject<UInputAction>(Outer, Name);
		Action->ValueType = Type;
		return Action;
	}

	void MapKey(UInputMappingContext* Context, UInputAction* Action, const FKey& Key, bool bNegate = false)
	{
		FEnhancedActionKeyMapping& Mapping = Context->MapKey(Action, Key);
		if (bNegate)
		{
			Mapping.Modifiers.Add(NewObject<UInputModifierNegate>(Context));
		}
	}

	FString FormatTime(double Hours)
	{
		const int32 TotalMinutes = FMath::RoundToInt(Hours * 60.0) % (24 * 60);
		return FString::Printf(TEXT("%02d:%02d SGT"), TotalMinutes / 60, TotalMinutes % 60);
	}
}

ASingaporeFlightPawn::ASingaporeFlightPawn()
{
	PrimaryActorTick.bCanEverTick = true;

	Collision = CreateDefaultSubobject<USphereComponent>(TEXT("Collision"));
	Collision->InitSphereRadius(SphereRadiusCm);
	Collision->SetCollisionProfileName(UCollisionProfile::Pawn_ProfileName);
	Collision->SetSimulatePhysics(false);
	RootComponent = Collision;

	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Collision);
	Camera->bUsePawnControlRotation = true;
	Camera->SetFieldOfView(80.0f);

	AutoPossessPlayer = EAutoReceiveInput::Disabled;
	bUseControllerRotationYaw = false;
	bUseControllerRotationPitch = false;
	bUseControllerRotationRoll = false;
}

void ASingaporeFlightPawn::BeginPlay()
{
	Super::BeginPlay();

	if (ACesiumSunSky* Sun = GetSunSky())
	{
		const FDateTime Today = FDateTime::Now();
		Sun->TimeZone = SingaporeTimeZone;
		Sun->UseDaylightSavingTime = false;
		Sun->Day = Today.GetDay();
		Sun->Month = Today.GetMonth();
		Sun->Year = Today.GetYear();
	}
	SetLocalTime(SpawnTimeHours);
	ApplyViewpoint(SingaporeViewpoints::Spawn);
	InitAutoShot();
}

// ---------------------------------------------------------------------------
// Capture automatique
// ---------------------------------------------------------------------------

void ASingaporeFlightPawn::InitAutoShot()
{
	const TCHAR* CommandLine = FCommandLine::Get();
	bAutoShot = FParse::Param(CommandLine, TEXT("AutoShot"));
	if (!bAutoShot)
	{
		return;
	}

	int32 View = 0;
	FParse::Value(CommandLine, TEXT("ShotView="), View);
	if (View >= 1 && View <= 9)
	{
		TeleportToViewpoint(View - 1);
	}
	// Point de vue libre : -ShotAt=lon,lat,hauteur,cap,tangage
	FString At;
	if (FParse::Value(CommandLine, TEXT("ShotAt="), At, false))
	{
		TArray<FString> Parts;
		At.ParseIntoArray(Parts, TEXT(","));
		if (Parts.Num() == 5)
		{
			const FSingaporeViewpoint Custom{TEXT("Point libre"), FCString::Atod(*Parts[0]), FCString::Atod(*Parts[1]),
				FCString::Atod(*Parts[2]), FCString::Atod(*Parts[3]), FCString::Atod(*Parts[4])};
			ApplyViewpoint(Custom);
		}
	}

	float Hour = static_cast<float>(SpawnTimeHours);
	if (FParse::Value(CommandLine, TEXT("ShotHour="), Hour))
	{
		SetLocalTime(Hour);
	}

	float MaxWait = static_cast<float>(AutoShotMaxWait);
	if (FParse::Value(CommandLine, TEXT("ShotMaxWait="), MaxWait))
	{
		AutoShotMaxWait = MaxWait;
	}
	FParse::Value(CommandLine, TEXT("ShotFile="), AutoShotFile);
	bAutoShotClip = FParse::Param(CommandLine, TEXT("ShotClip"));
	FParse::Value(CommandLine, TEXT("ShotSeq="), AutoShotSeqCount);
	FParse::Value(CommandLine, TEXT("ShotMove="), AutoShotMoveMps);
	FParse::Value(CommandLine, TEXT("ShotTurn="), AutoShotTurnDeg);
	FString PathSpec;
	if (FParse::Value(CommandLine, TEXT("ShotPath="), PathSpec, false))
	{
		TArray<FString> Points;
		PathSpec.TrimQuotes().ParseIntoArray(Points, TEXT(";"));
		for (const FString& P : Points)
		{
			TArray<FString> C;
			P.ParseIntoArray(C, TEXT(","));
			if (C.Num() == 3) AutoShotPath.Add(FVector(FCString::Atod(*C[0]), FCString::Atod(*C[1]), FCString::Atod(*C[2])));
		}
		FParse::Value(CommandLine, TEXT("ShotPathSpeed="), AutoShotPathSpeed);
		FParse::Value(CommandLine, TEXT("ShotPathDelay="), AutoShotPathDelay);
		if (AutoShotPath.Num() >= 2)
		{
			const FVector& A = AutoShotPath[0];
			const FSingaporeViewpoint Start{TEXT("Trajectoire"), A.X, A.Y, A.Z, 0.0, -5.0};
			ApplyViewpoint(Start);
			UE_LOG(LogSingapore, Display, TEXT("AutoShot : trajectoire de %d points à %.0f m/s après %.0f s"), AutoShotPath.Num(), AutoShotPathSpeed, AutoShotPathDelay);
		}
		else
		{
			AutoShotPath.Reset();
		}
	}

	// Commandes console de diagnostic, séparées par des « ; » (ex. -ShotExec="ShowFlag.Lighting 0").
	// Exécutées au premier tick : en BeginPlay, le pawn n'est pas encore possédé.
	FString Exec;
	if (FParse::Value(CommandLine, TEXT("ShotExec="), Exec, false))
	{
		Exec.TrimQuotes().ParseIntoArray(AutoShotCommands, TEXT(";"));
	}

	UE_LOG(LogSingapore, Display, TEXT("AutoShot : vue %d, %s, fichier %s"), View, *FormatTime(LocalTimeHours), *AutoShotFile);
}

void ASingaporeFlightPawn::TickAutoShot(float DeltaSeconds)
{
	AutoShotElapsed += DeltaSeconds;

	// Capture automatique : clavier et souris ignorés (la fenêtre peut prendre le focus pendant
	// que quelqu'un utilise le PC).
	if (!bAutoShotInputDisabled)
	{
		if (APlayerController* PC = Cast<APlayerController>(GetController()))
		{
			DisableInput(PC);
			bAutoShotInputDisabled = true;
		}
	}

	if (bAutoShotClip)
	{
		if (ASingaporeEnvironment* Environment = ASingaporeEnvironment::Find(this))
		{
			Environment->ToggleClipping();
			bAutoShotClip = false;
		}
	}

	if (AutoShotCommands.Num() > 0)
	{
		if (APlayerController* PC = Cast<APlayerController>(GetController()))
		{
			for (const FString& Command : AutoShotCommands)
			{
				PC->ConsoleCommand(Command.TrimStartAndEnd());
				UE_LOG(LogSingapore, Display, TEXT("AutoShot : commande « %s »"), *Command);
			}
			AutoShotCommands.Reset();
		}
	}

	if (AutoShotPath.Num() >= 2 && TickAutoShotPath(DeltaSeconds))
	{
		return;
	}

	// Demi-tour : 1 s pour tourner, 1 s tête tournée, 1 s pour revenir, puis la rafale démarre.
	if (AutoShotTurnTime >= 0.0)
	{
		AutoShotTurnTime += DeltaSeconds;
		// Les 3 premières images paient la relecture de la capture précédente : hors mesure.
		if (++AutoShotTurnFrames > 3)
		{
			AutoShotTurnFrameMs += DeltaSeconds * 1000.0;
			AutoShotTurnWorstMs = FMath::Max(AutoShotTurnWorstMs, DeltaSeconds * 1000.0);
		}
		float Progress = 100.f;
		for (TActorIterator<ACesium3DTileset> It(GetWorld()); It; ++It)
		{
			Progress = FMath::Min(Progress, It->GetLoadProgress());
		}
		AutoShotTurnMinProgress = FMath::Min(AutoShotTurnMinProgress, Progress);
		const double T = AutoShotTurnTime;
		const double Turn = T < 1.0 ? T : (T < 2.0 ? 1.0 : FMath::Max(0.0, 3.0 - T));
		Yaw = AutoShotTurnStartYaw + AutoShotTurnDeg * FMath::SmoothStep(0.0, 1.0, Turn);
		if (T >= 3.0)
		{
			Yaw = AutoShotTurnStartYaw;
			UE_LOG(LogSingapore, Display, TEXT("AutoShot : demi-tour de %.0f°, progression des tuiles min %.1f %% pendant le tour, %.1f %% au retour ; image %.1f ms en moyenne, pire %.0f ms"),
				AutoShotTurnDeg, AutoShotTurnMinProgress, Progress, AutoShotTurnFrameMs / FMath::Max(1, AutoShotTurnFrames - 3), AutoShotTurnWorstMs);
			AutoShotTurnTime = -1.0;
			AutoShotSeqIndex = 0;
			AutoShotSeqFrame = 0;
		}
		return;
	}

	// Rafale (contrôle dynamique du rendu) : une image toutes les 3 frames, caméra fixe ou
	// avançant à -ShotMove m/s le long de son cap.
	if (AutoShotSeqIndex >= 0)
	{
		AutoShotSeqFrameMs += DeltaSeconds * 1000.0;
		AutoShotSeqGpuMs += FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());
		++AutoShotSeqFrames;
		if (AutoShotMoveMps > 0.0)
		{
			const FVector Forward = Camera->GetForwardVector();
			SetActorLocation(GetActorLocation() + Forward * AutoShotMoveMps * 100.0 * DeltaSeconds);
		}
		if (++AutoShotSeqFrame % 3 == 0)
		{
			const FString Path = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Screenshots"),
				FString::Printf(TEXT("%s_%02d.png"), *AutoShotFile, AutoShotSeqIndex));
			FScreenshotRequest::RequestScreenshot(Path, true, false); // avec l'interface : crédits Google visibles
			if (++AutoShotSeqIndex >= AutoShotSeqCount)
			{
				UE_LOG(LogSingapore, Display, TEXT("AutoShot : rafale de %d images terminée, %.1f ms par image (%.0f i/s), GPU %.1f ms"),
					AutoShotSeqCount, AutoShotSeqFrameMs / AutoShotSeqFrames, 1000.0 * AutoShotSeqFrames / AutoShotSeqFrameMs,
					AutoShotSeqGpuMs / AutoShotSeqFrames);
				AutoShotSeqIndex = -1;
				AutoShotQuitAt = AutoShotElapsed + 3.0;
			}
		}
		return;
	}

	if (bAutoShotTaken)
	{
		if (AutoShotElapsed >= AutoShotQuitAt)
		{
			bAutoShot = false;
			if (APlayerController* PC = Cast<APlayerController>(GetController()))
			{
				PC->ConsoleCommand(TEXT("quit"));
			}
		}
		return;
	}

	float Progress = 100.0f;
	int32 Tilesets = 0;
	for (TActorIterator<ACesium3DTileset> It(GetWorld()); It; ++It)
	{
		Progress = FMath::Min(Progress, It->GetLoadProgress());
		++Tilesets;
	}
	// Shaders encore en compilation ou PSO en préchargement : l'image serait incomplète.
	int32 PendingShaders = static_cast<int32>(PipelineStateCache::NumActivePrecacheRequests());
	if (GShaderCompilingManager)
	{
		PendingShaders += GShaderCompilingManager->GetNumRemainingJobs();
	}

	// La couche rue doit aussi avoir fini ses cellules (et le clipping, ses textures).
	const ASingaporeStreetLayer* Street = ASingaporeStreetLayer::Find(this);
	const bool bStreetBusy = Street && Street->IsBusy();
	const bool bSettled = Tilesets > 0 && Progress >= 99.9f && PendingShaders == 0 && !bStreetBusy;
	AutoShotStable = bSettled ? AutoShotStable + DeltaSeconds : 0.0;

	const bool bReady = AutoShotStable >= 10.0 && AutoShotElapsed >= 20.0;
	if (bReady || AutoShotElapsed >= AutoShotMaxWait)
	{
		const FString Path = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Screenshots"), AutoShotFile + TEXT(".png"));
		FScreenshotRequest::RequestScreenshot(Path, true, false);
		UE_LOG(LogSingapore, Display, TEXT("AutoShot : capture %s (tuiles %.0f %%, shaders en attente %d, %.0f s%s)"),
			*Path, Progress, PendingShaders, AutoShotElapsed, bReady ? TEXT("") : TEXT(", délai max atteint"));
		bAutoShotTaken = true;
		AutoShotQuitAt = AutoShotElapsed + 5.0;
		if (AutoShotTurnDeg != 0.0)
		{
			AutoShotTurnTime = 0.0;
			AutoShotTurnStartYaw = Yaw;
			AutoShotSeqCount = FMath::Max(AutoShotSeqCount, 1);
		}
		else if (AutoShotSeqCount > 0)
		{
			AutoShotSeqIndex = 0;
			AutoShotSeqFrame = 0;
		}

		// Diagnostic : où est réellement la caméra, et que fait le soleil.
		const FVector Loc = GetActorLocation();
		if (const ACesiumGeoreference* Georeference = GetGeoreference())
		{
			const FVector Llh = Georeference->TransformUnrealPositionToLongitudeLatitudeHeight(Loc);
			UE_LOG(LogSingapore, Display, TEXT("AutoShot : pawn lon %.5f lat %.5f h %.1f m (Unreal %s)"),
				Llh.X, Llh.Y, Llh.Z, *Loc.ToString());
		}
		if (const APlayerController* PC = Cast<APlayerController>(GetController()))
		{
			FVector CamLoc;
			FRotator CamRot;
			PC->GetPlayerViewPoint(CamLoc, CamRot);
			UE_LOG(LogSingapore, Display, TEXT("AutoShot : cible de vue %s, caméra %s, rotation %s"),
				*GetNameSafe(PC->GetViewTarget()), *CamLoc.ToString(), *CamRot.ToString());
		}
		else
		{
			UE_LOG(LogSingapore, Warning, TEXT("AutoShot : le pawn n'est pas possédé par un PlayerController"));
		}
		if (const ACesiumSunSky* Sun = GetSunSky())
		{
			UE_LOG(LogSingapore, Display, TEXT("AutoShot : soleil %s, intensité %.2f, heure %.2f, date %02d/%02d/%d, TZ %.1f"),
				*Sun->DirectionalLight->GetComponentRotation().ToString(), Sun->DirectionalLight->Intensity,
				Sun->SolarTime, Sun->Day, Sun->Month, Sun->Year, Sun->TimeZone);
		}
		else
		{
			UE_LOG(LogSingapore, Warning, TEXT("AutoShot : aucun CesiumSunSky dans le niveau"));
		}
	}
}

// ---------------------------------------------------------------------------
// Entrées (Enhanced Input créé en code : pas d'asset à maintenir)
// ---------------------------------------------------------------------------

void ASingaporeFlightPawn::CreateInputObjects()
{
	if (Mapping)
	{
		return;
	}

	Mapping = NewObject<UInputMappingContext>(this, TEXT("IMC_SingaporeFlight"));

	MoveForwardAction = MakeAction(this, TEXT("IA_MoveForward"), EInputActionValueType::Axis1D);
	MoveRightAction = MakeAction(this, TEXT("IA_MoveRight"), EInputActionValueType::Axis1D);
	MoveUpAction = MakeAction(this, TEXT("IA_MoveUp"), EInputActionValueType::Axis1D);
	LookAction = MakeAction(this, TEXT("IA_Look"), EInputActionValueType::Axis2D);
	SprintAction = MakeAction(this, TEXT("IA_Sprint"), EInputActionValueType::Boolean);
	SpeedAction = MakeAction(this, TEXT("IA_Speed"), EInputActionValueType::Axis1D);
	TimeAction = MakeAction(this, TEXT("IA_Time"), EInputActionValueType::Axis1D);
	ScreenshotAction = MakeAction(this, TEXT("IA_Screenshot"), EInputActionValueType::Boolean);
	ClippingAction = MakeAction(this, TEXT("IA_Clipping"), EInputActionValueType::Boolean);
	TimeLapseAction = MakeAction(this, TEXT("IA_TimeLapse"), EInputActionValueType::Boolean);

	// AZERTY (ZQSD) et QWERTY (WASD) en même temps : les touches en double
	// tombent sur des positions inutilisées de l'autre disposition.
	MapKey(Mapping, MoveForwardAction, EKeys::W);
	MapKey(Mapping, MoveForwardAction, EKeys::Z);
	MapKey(Mapping, MoveForwardAction, EKeys::S, true);
	MapKey(Mapping, MoveRightAction, EKeys::D);
	MapKey(Mapping, MoveRightAction, EKeys::A, true);
	MapKey(Mapping, MoveRightAction, EKeys::Q, true);
	MapKey(Mapping, MoveUpAction, EKeys::SpaceBar);
	MapKey(Mapping, MoveUpAction, EKeys::LeftShift, true);
	MapKey(Mapping, LookAction, EKeys::Mouse2D);
	MapKey(Mapping, SprintAction, EKeys::LeftControl);
	MapKey(Mapping, SpeedAction, EKeys::MouseWheelAxis);
	MapKey(Mapping, TimeAction, EKeys::RightBracket);
	MapKey(Mapping, TimeAction, EKeys::LeftBracket, true);
	MapKey(Mapping, TimeAction, EKeys::Add);            // pavé numérique +, plus pratique en AZERTY
	MapKey(Mapping, TimeAction, EKeys::Subtract, true); // pavé numérique -
	MapKey(Mapping, ScreenshotAction, EKeys::F2);
	MapKey(Mapping, ClippingAction, EKeys::C);
	MapKey(Mapping, TimeLapseAction, EKeys::T);

	const FKey DigitKeys[9] = {EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five,
		EKeys::Six, EKeys::Seven, EKeys::Eight, EKeys::Nine};
	const FKey NumpadKeys[9] = {EKeys::NumPadOne, EKeys::NumPadTwo, EKeys::NumPadThree, EKeys::NumPadFour,
		EKeys::NumPadFive, EKeys::NumPadSix, EKeys::NumPadSeven, EKeys::NumPadEight, EKeys::NumPadNine};
	for (int32 i = 0; i < 9; ++i)
	{
		UInputAction* Action = MakeAction(this, *FString::Printf(TEXT("IA_Teleport%d"), i + 1),
			EInputActionValueType::Boolean);
		MapKey(Mapping, Action, DigitKeys[i]);
		MapKey(Mapping, Action, NumpadKeys[i]);
		TeleportActions.Add(Action);
	}

	const FKey InterfaceKeys[] = {EKeys::Escape, EKeys::F1, EKeys::M, EKeys::H, EKeys::Up, EKeys::Down,
		EKeys::Left, EKeys::Right, EKeys::Enter, EKeys::Comma, EKeys::Semicolon};
	for (int32 i = 0; i < UE_ARRAY_COUNT(InterfaceKeys); ++i)
	{
		UInputAction* Action = MakeAction(this, *FString::Printf(TEXT("IA_Interface%d"), i), EInputActionValueType::Boolean);
		MapKey(Mapping, Action, InterfaceKeys[i]);
		InterfaceActions.Add(Action);
	}
}

void ASingaporeFlightPawn::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);
	CreateInputObjects();

	if (const APlayerController* PC = Cast<APlayerController>(GetController()))
	{
		if (UEnhancedInputLocalPlayerSubsystem* Subsystem =
				ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(PC->GetLocalPlayer()))
		{
			Subsystem->AddMappingContext(Mapping, 0);
		}
	}

	UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(PlayerInputComponent);
	if (!Input)
	{
		UE_LOG(LogSingapore, Error, TEXT("Enhanced Input absent : vérifie Config/DefaultInput.ini"));
		return;
	}

	Input->BindAction(MoveForwardAction, ETriggerEvent::Triggered, this, &ThisClass::OnMoveForward);
	Input->BindAction(MoveRightAction, ETriggerEvent::Triggered, this, &ThisClass::OnMoveRight);
	Input->BindAction(MoveUpAction, ETriggerEvent::Triggered, this, &ThisClass::OnMoveUp);
	Input->BindAction(LookAction, ETriggerEvent::Triggered, this, &ThisClass::OnLook);
	Input->BindAction(SprintAction, ETriggerEvent::Triggered, this, &ThisClass::OnSprint);
	Input->BindAction(SpeedAction, ETriggerEvent::Triggered, this, &ThisClass::OnSpeed);
	Input->BindAction(TimeAction, ETriggerEvent::Started, this, &ThisClass::OnTime);
	Input->BindAction(ScreenshotAction, ETriggerEvent::Started, this, &ThisClass::OnScreenshot);
	Input->BindAction(ClippingAction, ETriggerEvent::Started, this, &ThisClass::OnClipping);
	Input->BindAction(TimeLapseAction, ETriggerEvent::Started, this, &ThisClass::OnTimeLapse);
	for (UInputAction* Action : TeleportActions)
	{
		Input->BindAction(Action, ETriggerEvent::Started, this, &ThisClass::OnTeleport);
	}
	for (UInputAction* Action : InterfaceActions)
	{
		Input->BindAction(Action, ETriggerEvent::Started, this, &ThisClass::OnInterfaceKey);
	}
}

bool ASingaporeFlightPawn::IsMenuOpen() const
{
	const APlayerController* PC = Cast<APlayerController>(GetController());
	const ASingaporeHUD* Hud = PC ? Cast<ASingaporeHUD>(PC->GetHUD()) : nullptr;
	return Hud && Hud->IsMenuOpen();
}

void ASingaporeFlightPawn::OnInterfaceKey(const FInputActionInstance& Instance)
{
	APlayerController* PC = Cast<APlayerController>(GetController());
	ASingaporeHUD* Hud = PC ? Cast<ASingaporeHUD>(PC->GetHUD()) : nullptr;
	if (!Hud)
	{
		return;
	}
	enum { KeyEscape, KeyF1, KeyM, KeyH, KeyUp, KeyDown, KeyLeft, KeyRight, KeyEnter, KeyComma, KeySemicolon };
	switch (InterfaceActions.IndexOfByKey(Instance.GetSourceAction()))
	{
	case KeyEscape: Hud->ToggleMenu(); break;
	case KeyF1: Hud->ToggleHelp(); break;
	case KeyM: Hud->ToggleMinimap(); break;
	case KeyH: Hud->ToggleInterface(); break;
	case KeyUp: if (Hud->IsMenuOpen()) Hud->MenuMove(-1); break;
	case KeyDown: if (Hud->IsMenuOpen()) Hud->MenuMove(1); break;
	case KeyLeft: if (Hud->IsMenuOpen()) Hud->MenuChange(-1); break;
	case KeyRight: if (Hud->IsMenuOpen()) Hud->MenuChange(1); break;
	case KeyEnter: if (Hud->IsMenuOpen()) Hud->MenuValidate(); break;
	case KeyComma: Hud->ZoomMap(-1); break;
	case KeySemicolon: Hud->ZoomMap(1); break;
	default: break;
	}
}

void ASingaporeFlightPawn::OnMoveForward(const FInputActionValue& Value) { if (!IsMenuOpen()) ForwardInput += Value.Get<float>(); }
void ASingaporeFlightPawn::OnMoveRight(const FInputActionValue& Value) { if (!IsMenuOpen()) RightInput += Value.Get<float>(); }
void ASingaporeFlightPawn::OnMoveUp(const FInputActionValue& Value) { if (!IsMenuOpen()) UpInput += Value.Get<float>(); }
void ASingaporeFlightPawn::OnSprint(const FInputActionValue& Value) { bSprint = Value.Get<bool>(); }

void ASingaporeFlightPawn::OnLook(const FInputActionValue& Value)
{
	if (IsMenuOpen())
	{
		return;
	}
	const FVector2D Delta = Value.Get<FVector2D>();
	Yaw = FMath::Fmod(Yaw + Delta.X * LookSensitivity, 360.0);
	Pitch = FMath::Clamp(Pitch + Delta.Y * LookSensitivity, -89.0, 89.0);
}

void ASingaporeFlightPawn::OnSpeed(const FInputActionValue& Value)
{
	const float Notches = Value.Get<float>();
	if (FMath::IsNearlyZero(Notches) || IsMenuOpen()) // menu : la molette règle la ligne survolée
	{
		return;
	}
	SpeedMps = FMath::Clamp(SpeedMps * FMath::Pow(SpeedStep, (double)FMath::Sign(Notches)), MinSpeedMps, MaxSpeedMps);
	ShowMessage(FString::Printf(TEXT("Vitesse : %.0f m/s"), SpeedMps));
}

void ASingaporeFlightPawn::OnTime(const FInputActionValue& Value)
{
	const float Direction = Value.Get<float>();
	if (!FMath::IsNearlyZero(Direction))
	{
		SetLocalTime(LocalTimeHours + FMath::Sign(Direction) * TimeStepHours);
		ShowMessage(FormatTime(LocalTimeHours), FColor::Yellow);
	}
}

void ASingaporeFlightPawn::OnScreenshot(const FInputActionValue&)
{
	FScreenshotRequest::RequestScreenshot(true);
	ShowMessage(TEXT("Capture enregistrée dans Saved/Screenshots"));
}

void ASingaporeFlightPawn::OnClipping(const FInputActionValue&)
{
	if (ASingaporeEnvironment* Environment = ASingaporeEnvironment::Find(this))
	{
		ShowMessage(Environment->ToggleClipping() ? TEXT("Clipping : activé") : TEXT("Clipping : coupé"), FColor::Orange);
	}
}

void ASingaporeFlightPawn::OnTimeLapse(const FInputActionValue&)
{
	bTimeLapse = !bTimeLapse;
	ShowMessage(bTimeLapse ? TEXT("Temps accéléré") : TEXT("Temps arrêté"), FColor::Yellow);
}

void ASingaporeFlightPawn::OnTeleport(const FInputActionInstance& Instance)
{
	const int32 Index = TeleportActions.IndexOfByKey(Instance.GetSourceAction());
	if (Index != INDEX_NONE)
	{
		TeleportToViewpoint(Index);
	}
}

// ---------------------------------------------------------------------------
// Géoréférence, heure, téléportations
// ---------------------------------------------------------------------------

ACesiumGeoreference* ASingaporeFlightPawn::GetGeoreference() const
{
	return ACesiumGeoreference::GetDefaultGeoreference(this);
}

ACesiumSunSky* ASingaporeFlightPawn::GetSunSky() const
{
	for (TActorIterator<ACesiumSunSky> It(GetWorld()); It; ++It)
	{
		return *It;
	}
	return nullptr;
}

FQuat ASingaporeFlightPawn::LocalFrame() const
{
	const ACesiumGeoreference* Georeference = GetGeoreference();
	if (!Georeference)
	{
		return FQuat::Identity;
	}
	FMatrix EastSouthUp = Georeference->ComputeEastSouthUpToUnrealTransformation(GetActorLocation());
	EastSouthUp.RemoveScaling();
	EastSouthUp.SetOrigin(FVector::ZeroVector);
	return FQuat(EastSouthUp);
}

void ASingaporeFlightPawn::SetLocalTime(double Hours)
{
	LocalTimeHours = FMath::Fmod(FMath::Fmod(Hours, 24.0) + 24.0, 24.0);
	if (ACesiumSunSky* Sun = GetSunSky())
	{
		Sun->SolarTime = LocalTimeHours;
		Sun->UpdateSun();
	}
}

void ASingaporeFlightPawn::TeleportToViewpoint(int32 Index)
{
	if (Index >= 0 && Index < UE_ARRAY_COUNT(SingaporeViewpoints::Teleports))
	{
		ApplyViewpoint(SingaporeViewpoints::Teleports[Index]);
	}
}

bool ASingaporeFlightPawn::TickAutoShotPath(float DeltaSeconds)
{
	if (AutoShotElapsed < AutoShotPathDelay)
	{
		return true; // chargement : on attend sans capturer
	}
	const ACesiumGeoreference* Geo = GetGeoreference();
	if (!Geo)
	{
		return false;
	}
	if (AutoShotPathTime < 0.0)
	{
		AutoShotPathTime = 0.0;
		UE_LOG(LogSingapore, Display, TEXT("Trajet : départ"));
		// Ramasse-miettes : durée de chaque passe, pour attribuer les à-coups isolés.
		static double GcStart = 0.0;
		FCoreUObjectDelegates::GetPreGarbageCollectDelegate().AddLambda([] { GcStart = FPlatformTime::Seconds(); });
		FCoreUObjectDelegates::GetPostGarbageCollect().AddLambda([]
		{
			UE_LOG(LogSingapore, Display, TEXT("Ramasse-miettes : %.0f ms"), (FPlatformTime::Seconds() - GcStart) * 1000.0);
		});
	}
	AutoShotPathTime += DeltaSeconds;

	// Abscisse curviligne en mètres (équirectangulaire locale, suffisant sur quelques km).
	const double Kx = 111320.0 * FMath::Cos(FMath::DegreesToRadians(AutoShotPath[0].Y)), Ky = 110574.0;
	double S = AutoShotPathTime * AutoShotPathSpeed;
	int32 Seg = 0;
	double SegLen = 0.0;
	for (; Seg < AutoShotPath.Num() - 1; ++Seg)
	{
		const FVector D = AutoShotPath[Seg + 1] - AutoShotPath[Seg];
		SegLen = FMath::Sqrt(FMath::Square(D.X * Kx) + FMath::Square(D.Y * Ky));
		if (S <= SegLen) break;
		S -= SegLen;
	}
	const bool bDone = Seg >= AutoShotPath.Num() - 1;
	if (bDone) { Seg = AutoShotPath.Num() - 2; S = SegLen; }
	const FVector A = AutoShotPath[Seg], B = AutoShotPath[Seg + 1];
	FVector P = FMath::Lerp(A, B, SegLen > 0.0 ? S / SegLen : 1.0);
	// Évitement : on ne traverse pas les bâtiments. Point le plus haut touché par un rayon vertical
	// ici et 30 m devant ; on garde 6 m au-dessus, on monte vite (12 m/s) et on redescend doucement.
	{
		const FVector2D Dir2 = FVector2D((B.X - A.X) * Kx, (B.Y - A.Y) * Ky).GetSafeNormal();
		double Top = -1.0e9;
		for (const double Ahead : {0.0, 15.0, 30.0})
		{
			const FVector Q(P.X + Dir2.X * Ahead / Kx, P.Y + Dir2.Y * Ahead / Ky, 0.0);
			const FVector From = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(Q.X, Q.Y, P.Z + 300.0));
			const FVector To = Geo->TransformLongitudeLatitudeHeightPositionToUnreal(FVector(Q.X, Q.Y, -50.0));
			FHitResult Hit;
			FCollisionQueryParams Params(SCENE_QUERY_STAT(ShotPathClearance), true, this);
			if (GetWorld()->LineTraceSingleByChannel(Hit, From, To, ECC_Visibility, Params))
			{
				Top = FMath::Max(Top, Geo->TransformUnrealPositionToLongitudeLatitudeHeight(Hit.ImpactPoint).Z);
			}
		}
		const double Wanted = FMath::Max(P.Z, Top + 6.0);
		if (AutoShotPathHeight < -1.0e8) AutoShotPathHeight = Wanted;
		AutoShotPathHeight = Wanted > AutoShotPathHeight
			? FMath::Min(Wanted, AutoShotPathHeight + 12.0 * DeltaSeconds)
			: FMath::Max(Wanted, AutoShotPathHeight - 4.0 * DeltaSeconds);
		P.Z = AutoShotPathHeight;
	}
	SetActorLocation(Geo->TransformLongitudeLatitudeHeightPositionToUnreal(P), false, nullptr, ETeleportType::TeleportPhysics);
	Velocity = FVector::ZeroVector;
	// Cap du segment + balayage ±40° (période 9 s), tangage qui oscille entre -18° et +6°.
	const double Heading = FMath::RadiansToDegrees(FMath::Atan2((B.X - A.X) * Kx, (B.Y - A.Y) * Ky));
	Yaw = Heading - 90.0 + 40.0 * FMath::Sin(AutoShotPathTime * 2.0 * PI / 9.0);
	Pitch = -6.0 + 12.0 * FMath::Sin(AutoShotPathTime * 2.0 * PI / 13.0);

	float Progress = 100.f;
	for (TActorIterator<ACesium3DTileset> It(GetWorld()); It; ++It) Progress = FMath::Min(Progress, It->GetLoadProgress());
	const double Ms = DeltaSeconds * 1000.0;
	if (AutoShotPathSkip > 0)
	{
		--AutoShotPathSkip; // la capture d'écran coûte 250 à 400 ms : hors mesure
	}
	else
	{
		AutoShotPathSecondMs += Ms;
		AutoShotPathWorstMs = FMath::Max(AutoShotPathWorstMs, Ms);
		AutoShotPathGpuMs += FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());
		AutoShotPathGameMs += FPlatformTime::ToMilliseconds(GGameThreadTime);
		AutoShotPathRenderMs += FPlatformTime::ToMilliseconds(GRenderThreadTime);
		++AutoShotPathFrames;
		if (Ms > 50.0) ++AutoShotPathHitches;
		if (Ms > 80.0)
		{
			UE_LOG(LogSingapore, Display, TEXT("À-coup t=%.2f s : %.0f ms (jeu %.0f, rendu %.0f, GPU %.0f)"), AutoShotPathTime, Ms,
				FPlatformTime::ToMilliseconds(GGameThreadTime), FPlatformTime::ToMilliseconds(GRenderThreadTime),
				FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles()));
		}
	}
	AutoShotPathMinProgress = FMath::Min(AutoShotPathMinProgress, Progress);
	AutoShotPathSecond += DeltaSeconds;
	if (AutoShotPathSecond >= 1.0 || bDone)
	{
		UE_LOG(LogSingapore, Display, TEXT("Trajet t=%3.0f s : %.5f %.5f h %3.0f m, tuiles min %5.1f %%, image %5.1f ms (pire %3.0f), GPU %5.1f ms, à-coups %d, jeu %4.1f ms, rendu %4.1f ms"),
			AutoShotPathTime, P.X, P.Y, P.Z, AutoShotPathMinProgress, AutoShotPathSecondMs / FMath::Max(1, AutoShotPathFrames),
			AutoShotPathWorstMs, AutoShotPathGpuMs / FMath::Max(1, AutoShotPathFrames), AutoShotPathHitches,
			AutoShotPathGameMs / FMath::Max(1, AutoShotPathFrames), AutoShotPathRenderMs / FMath::Max(1, AutoShotPathFrames));
		AutoShotPathSecond = 0.0;
		AutoShotPathSecondMs = AutoShotPathWorstMs = AutoShotPathGpuMs = AutoShotPathGameMs = AutoShotPathRenderMs = 0.0;
		AutoShotPathFrames = AutoShotPathHitches = 0;
		AutoShotPathMinProgress = 100.f;
	}
	const int32 ShotIndex = FMath::FloorToInt(AutoShotPathTime / 2.0);
	if (ShotIndex >= AutoShotPathShot)
	{
		AutoShotPathShot = ShotIndex + 1;
		const FString Path = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Screenshots"), FString::Printf(TEXT("%s_t%02d.png"), *AutoShotFile, ShotIndex));
		FScreenshotRequest::RequestScreenshot(Path, true, false);
		AutoShotPathSkip = 3;
	}
	if (bDone)
	{
		UE_LOG(LogSingapore, Display, TEXT("Trajet : arrivée après %.0f s"), AutoShotPathTime);
		AutoShotPath.Reset();
		bAutoShotTaken = true;
		AutoShotQuitAt = AutoShotElapsed + 2.0;
		return false;
	}
	return true;
}

void ASingaporeFlightPawn::ApplyViewpoint(const FSingaporeViewpoint& Viewpoint)
{
	const ACesiumGeoreference* Georeference = GetGeoreference();
	if (!Georeference)
	{
		UE_LOG(LogSingapore, Warning, TEXT("Pas de CesiumGeoreference dans le niveau"));
		return;
	}

	const FVector Target = Georeference->TransformLongitudeLatitudeHeightPositionToUnreal(
		FVector(Viewpoint.Longitude, Viewpoint.Latitude, Viewpoint.Height));
	SetActorLocation(Target, false, nullptr, ETeleportType::TeleportPhysics);

	// Lacet 0 = est (+X), cap 0 = nord (-Y en est-sud-haut) : lacet = cap - 90.
	Yaw = Viewpoint.HeadingDeg - 90.0;
	Pitch = Viewpoint.PitchDeg;
	Velocity = FVector::ZeroVector;
	ShowMessage(Viewpoint.Name, FColor::Cyan);
}

// ---------------------------------------------------------------------------
// Vol et collisions
// ---------------------------------------------------------------------------

void ASingaporeFlightPawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	const FQuat Frame = LocalFrame();
	const FVector Up = Frame.GetUpVector();
	const FVector Forward = Frame.RotateVector(FRotator(0.0, Yaw, 0.0).Vector());
	const FVector Right = Frame.RotateVector(FRotator(0.0, Yaw + 90.0, 0.0).Vector());

	if (AController* PC = GetController())
	{
		PC->SetControlRotation((Frame * FRotator(Pitch, Yaw, 0.0).Quaternion()).Rotator());
	}

	FVector Wish = Forward * FMath::Clamp(ForwardInput, -1.0, 1.0)
		+ Right * FMath::Clamp(RightInput, -1.0, 1.0)
		+ Up * FMath::Clamp(UpInput, -1.0, 1.0);
	Wish = Wish.GetClampedToMaxSize(1.0);

	const double Speed = SpeedMps * (bSprint ? SprintMultiplier : 1.0) * CmPerMeter;
	const FVector TargetVelocity = Wish * Speed;
	const double Alpha = 1.0 - FMath::Exp(-Responsiveness * DeltaSeconds);
	Velocity = FMath::Lerp(Velocity, TargetVelocity, Alpha);
	if (Wish.IsNearlyZero() && Velocity.SizeSquared() < 1.0)
	{
		Velocity = FVector::ZeroVector;
	}

	const bool bGroundOnly = Velocity.Size() > GroundOnlyAboveMps * CmPerMeter;
	if (!Velocity.IsNearlyZero())
	{
		MoveWithCollisions(Velocity * DeltaSeconds, bGroundOnly);
	}
	if (!bGroundOnly)
	{
		PushOutIfStuck();
	}

	ForwardInput = RightInput = UpInput = 0.0;
	bSprint = false;

	if (bTimeLapse)
	{
		SetLocalTime(LocalTimeHours + TimeLapseHoursPerSecond * DeltaSeconds);
	}

	if (bAutoShot)
	{
		TickAutoShot(DeltaSeconds);
	}
}

void ASingaporeFlightPawn::MoveWithCollisions(const FVector& Delta, bool bGroundOnly)
{
	if (bGroundOnly)
	{
		// Grande vitesse : on traverse les murs, seules les surfaces tournées vers le haut arrêtent.
		const FVector Start = GetActorLocation();
		const FVector End = Start + Delta;
		const FVector Up = LocalFrame().GetUpVector();
		FHitResult Hit;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(SingaporeGround), true, this);
		if (GetWorld()->LineTraceSingleByChannel(Hit, Start, End, ECC_Visibility, Params)
			&& FVector::DotProduct(Hit.ImpactNormal, Up) > 0.6)
		{
			SetActorLocation(Hit.ImpactPoint + Up * (SphereRadiusCm * 2.0), false);
			Velocity = FVector::VectorPlaneProject(Velocity, Up);
			return;
		}
		SetActorLocation(End, false);
		return;
	}

	FHitResult Hit;
	AddActorWorldOffset(Delta, true, &Hit);
	if (Hit.bStartPenetrating)
	{
		return; // PushOutIfStuck s'en charge
	}
	if (!Hit.IsValidBlockingHit())
	{
		return;
	}

	// Glissement le long de la surface, puis d'une seconde surface (coins).
	const FVector Normal = Hit.Normal;
	Velocity = FVector::VectorPlaneProject(Velocity, Normal);
	const FVector Slide = FVector::VectorPlaneProject(Delta * (1.0 - Hit.Time), Normal);

	FHitResult SecondHit;
	AddActorWorldOffset(Slide, true, &SecondHit);
	if (SecondHit.IsValidBlockingHit() && !SecondHit.bStartPenetrating)
	{
		Velocity = FVector::VectorPlaneProject(Velocity, SecondHit.Normal);
		const FVector Crease = FVector::CrossProduct(Normal, SecondHit.Normal).GetSafeNormal();
		const FVector Remaining = Slide * (1.0 - SecondHit.Time);
		AddActorWorldOffset(Crease * FVector::DotProduct(Remaining, Crease), true);
	}
}

void ASingaporeFlightPawn::PushOutIfStuck()
{
	FCollisionQueryParams Params(SCENE_QUERY_STAT(SingaporeStuck), false, this);
	const FCollisionShape Shape = FCollisionShape::MakeSphere(static_cast<float>(SphereRadiusCm * 0.9));
	if (GetWorld()->OverlapBlockingTestByChannel(GetActorLocation(), FQuat::Identity,
			Collision->GetCollisionObjectType(), Shape, Params, Collision->GetCollisionResponseToChannels()))
	{
		// Coincé (tuile chargée autour de nous, par exemple) : on remonte.
		AddActorWorldOffset(LocalFrame().GetUpVector() * SphereRadiusCm, false);
	}
}

void ASingaporeFlightPawn::ShowMessage(const FString& Text, FColor Color) const
{
	if (GEngine)
	{
		GEngine->AddOnScreenDebugMessage(reinterpret_cast<uint64>(this), 2.0f, Color, Text);
	}
}
