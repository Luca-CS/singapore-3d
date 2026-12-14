#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "SingaporeFlightPawn.generated.h"

class UCameraComponent;
class USphereComponent;
class UInputAction;
class UInputMappingContext;
class ACesiumGeoreference;
class ACesiumSunSky;
struct FInputActionValue;
struct FInputActionInstance;
struct FSingaporeViewpoint;

/**
 * Vol créatif (SPEC §3) : ZQSD/WASD, Espace/Shift, Ctrl ×4, molette 2–1 500 m/s,
 * inertie légère, pas de roulis, verticale locale (géoréférence Cesium),
 * collisions par sweep sphérique avec glissement, téléportations 1–9, heure [ ],
 * T pour faire défiler le temps, C pour couper ou remettre le clipping (SPEC §4f).
 */
UCLASS()
class SINGAPORERTX_API ASingaporeFlightPawn : public APawn
{
	GENERATED_BODY()

public:
	ASingaporeFlightPawn();

	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

	/** Téléportation 0..8 (touches 1..9). */
	UFUNCTION(BlueprintCallable, Category = "Singapore")
	void TeleportToViewpoint(int32 Index);

	/** Heure locale SGT en heures décimales (18.25 = 18:15). */
	UFUNCTION(BlueprintCallable, Category = "Singapore")
	void SetLocalTime(double Hours);

	UFUNCTION(BlueprintPure, Category = "Singapore")
	double GetLocalTime() const { return LocalTimeHours; }

	UFUNCTION(BlueprintPure, Category = "Singapore")
	double GetSpeedSetting() const { return SpeedMps; }

	bool IsTimeLapse() const { return bTimeLapse; }
	void SetTimeLapse(bool bEnabled) { bTimeLapse = bEnabled; }

	UPROPERTY(EditAnywhere, Category = "Flight", meta = (Units = "MetersPerSecond"))
	double MinSpeedMps = 2.0;

	UPROPERTY(EditAnywhere, Category = "Flight", meta = (Units = "MetersPerSecond"))
	double MaxSpeedMps = 1500.0;

	UPROPERTY(EditAnywhere, Category = "Flight", meta = (Units = "MetersPerSecond"))
	double SpeedMps = 50.0;

	/** Facteur appliqué à chaque cran de molette (échelle log). */
	UPROPERTY(EditAnywhere, Category = "Flight")
	double SpeedStep = 1.25;

	UPROPERTY(EditAnywhere, Category = "Flight")
	double SprintMultiplier = 4.0;

	/** Réactivité de l'inertie (1/s) : plus c'est grand, moins il y a d'inertie. */
	UPROPERTY(EditAnywhere, Category = "Flight")
	double Responsiveness = 6.0;

	/** Au-delà, seules les surfaces « sol » (normale vers le haut) bloquent. */
	UPROPERTY(EditAnywhere, Category = "Flight", meta = (Units = "MetersPerSecond"))
	double GroundOnlyAboveMps = 300.0;

	/** Degrés par unité de souris. */
	UPROPERTY(EditAnywhere, Category = "Flight")
	double LookSensitivity = 0.15;

	UPROPERTY(EditAnywhere, Category = "Time")
	double SpawnTimeHours = 18.25;

	UPROPERTY(EditAnywhere, Category = "Time")
	double TimeStepHours = 0.5;

	/** Touche T : le temps défile à cette vitesse (heures de jeu par seconde réelle). */
	UPROPERTY(EditAnywhere, Category = "Time")
	double TimeLapseHoursPerSecond = 0.1;

protected:
	virtual void BeginPlay() override;

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USphereComponent> Collision;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UCameraComponent> Camera;

	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> Mapping;

	UPROPERTY(Transient) TObjectPtr<UInputAction> MoveForwardAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> MoveRightAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> MoveUpAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> LookAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> SprintAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> SpeedAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> TimeAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> ScreenshotAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> ClippingAction;
	UPROPERTY(Transient) TObjectPtr<UInputAction> TimeLapseAction;
	UPROPERTY(Transient) TArray<TObjectPtr<UInputAction>> TeleportActions;
	/** Touches d'interface : Échap, F1, M, H, flèches, Entrée, virgule, point-virgule. */
	UPROPERTY(Transient) TArray<TObjectPtr<UInputAction>> InterfaceActions;

	void CreateInputObjects();

	void OnMoveForward(const FInputActionValue& Value);
	void OnMoveRight(const FInputActionValue& Value);
	void OnMoveUp(const FInputActionValue& Value);
	void OnLook(const FInputActionValue& Value);
	void OnSprint(const FInputActionValue& Value);
	void OnSpeed(const FInputActionValue& Value);
	void OnTime(const FInputActionValue& Value);
	void OnScreenshot(const FInputActionValue& Value);
	void OnClipping(const FInputActionValue& Value);
	void OnTimeLapse(const FInputActionValue& Value);
	void OnTeleport(const FInputActionInstance& Instance);
	void OnInterfaceKey(const FInputActionInstance& Instance);
	bool IsMenuOpen() const;

	ACesiumGeoreference* GetGeoreference() const;
	ACesiumSunSky* GetSunSky() const;

	/** Repère local est-sud-haut → Unreal à la position courante. */
	FQuat LocalFrame() const;

	void ApplyViewpoint(const FSingaporeViewpoint& Viewpoint);
	void MoveWithCollisions(const FVector& Delta, bool bGroundOnly);
	void PushOutIfStuck();
	void ShowMessage(const FString& Text, FColor Color = FColor::White) const;

	FVector Velocity = FVector::ZeroVector;
	double ForwardInput = 0.0;
	double RightInput = 0.0;
	double UpInput = 0.0;
	bool bSprint = false;

	/** Orientation dans le repère local (lacet 0 = est, sens horaire vu du dessus). */
	double Yaw = 0.0;
	double Pitch = 0.0;

	double LocalTimeHours = 18.25;
	bool bTimeLapse = false;

	// Capture automatique (tests visuels) :
	//   -AutoShot [-ShotView=0..9] [-ShotHour=18.25] [-ShotFile=Nom] [-ShotMaxWait=240]
	// Se place au point de vue (0 = spawn), attend le chargement des tuiles, capture, puis quitte.
	void InitAutoShot();
	void TickAutoShot(float DeltaSeconds);
	bool bAutoShot = false;
	bool bAutoShotTaken = false;
	double AutoShotElapsed = 0.0;
	double AutoShotStable = 0.0;
	double AutoShotMaxWait = 240.0;
	double AutoShotQuitAt = -1.0;
	FString AutoShotFile = TEXT("AutoShot");
	TArray<FString> AutoShotCommands;
	bool bAutoShotClip = false;
	bool bAutoShotInputDisabled = false;
	// Rafale : -ShotSeq=N images (une toutes les 3 frames), -ShotMove=m/s pour avancer pendant la rafale.
	int32 AutoShotSeqCount = 0;
	int32 AutoShotSeqIndex = -1;
	int32 AutoShotSeqFrame = 0;
	double AutoShotMoveMps = 0.0;
	double AutoShotSeqFrameMs = 0.0;
	double AutoShotSeqGpuMs = 0.0;
	int32 AutoShotSeqFrames = 0;
	// Test « demi-tour » (-ShotTurn=degrés) : tourne la tête, attend, revient, puis lance la rafale.
	// Mesure si les tuiles hors champ ont été jetées (progression Cesium, image avant/après).
	double AutoShotTurnDeg = 0.0;
	double AutoShotTurnTime = -1.0;
	double AutoShotTurnStartYaw = 0.0;
	float AutoShotTurnMinProgress = 100.f;
	double AutoShotTurnFrameMs = 0.0;
	double AutoShotTurnWorstMs = 0.0;
	int32 AutoShotTurnFrames = 0;
	// Trajectoire (-ShotPath="lon,lat,h;lon,lat,h;..." -ShotPathSpeed=m/s -ShotPathDelay=s) : après
	// le chargement, la caméra suit le tracé en balayant à gauche et à droite ; mesures chaque
	// seconde et une image toutes les 2 s (<fichier>_tNN.png). Voir docs/BUGS.md.
	TArray<FVector> AutoShotPath;
	double AutoShotPathSpeed = 12.0;
	double AutoShotPathDelay = 60.0;
	double AutoShotPathTime = -1.0;
	double AutoShotPathSecond = 0.0;
	double AutoShotPathSecondMs = 0.0;
	double AutoShotPathWorstMs = 0.0;
	double AutoShotPathGpuMs = 0.0;
	double AutoShotPathGameMs = 0.0;
	double AutoShotPathRenderMs = 0.0;
	int32 AutoShotPathFrames = 0;
	int32 AutoShotPathShot = 0;
	float AutoShotPathMinProgress = 100.f;
	int32 AutoShotPathHitches = 0;
	double AutoShotPathHeight = -1.0e9; // hauteur suivie (évitement des toits)
	int32 AutoShotPathSkip = 0; // images ignorées après une capture (relecture de la capture)
	bool TickAutoShotPath(float DeltaSeconds);
};
