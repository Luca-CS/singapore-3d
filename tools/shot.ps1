# Capture automatique d'un point de vue : lance le jeu, attend le chargement des tuiles, capture, quitte.
# Exemple : .\shot.ps1 -View 1 -Hour 18.25 -Name mbs-1815
param(
    [int]$View = 0,            # 0 = spawn, 1..9 = téléportations
    [double]$Hour = 18.25,     # heure SGT décimale
    [string]$Name = "AutoShot",
    [int]$MaxWait = 240,
    [switch]$Clip,             # bascule le clipping (touche C) avant la capture : le coupe si la couche rue est active
    [string]$At = "",          # point de vue libre « lon,lat,hauteur,cap,tangage »
    [switch]$NoStreet,         # tuiles seules, sans couche rue ni trafic
    [int]$Seq = 0,             # rafale de N images après la capture (contrôle dynamique, voir tools/flicker.py)
    [double]$Move = 0,         # vitesse d'avance pendant la rafale (m/s)
    [double]$Turn = 0,         # demi-tour de N degrés avant la rafale (tuiles jetées hors champ ? voir tools/turncheck.py)
    [string]$Exec = "",        # commandes console de diagnostic, séparées par « ; »
    [string[]]$Extra = @(),    # arguments de jeu supplémentaires (ex. -TileCacheMB=2048 -CulledSSE=16)
    [string]$Path = "",        # trajectoire « lon,lat,h;lon,lat,h;... » après -PathDelay s de chargement
    [double]$PathSpeed = 12,   # m/s le long de la trajectoire
    [double]$PathDelay = 60,   # secondes de chargement avant le départ
    [string]$EngineDir = "F:\Epic Games\UE_5.8"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "unreal\SingaporeRTX\SingaporeRTX.uproject"
$editor = Join-Path $EngineDir "Engine\Binaries\Win64\UnrealEditor.exe"
$out = Join-Path $root "unreal\SingaporeRTX\Saved\Screenshots\$Name.png"
if (Test-Path $out) { Remove-Item $out }

$hourArg = $Hour.ToString([Globalization.CultureInfo]::InvariantCulture)
$gameArgs = @(
    "`"$project`"", '/Game/Maps/Singapore', '-game', '-windowed', '-ResX=1920', '-ResY=1080',
    '-AutoShot', "-ShotView=$View", "-ShotHour=$hourArg", "-ShotFile=$Name", "-ShotMaxWait=$MaxWait", '-nosplash')
if ($Clip) { $gameArgs += '-ShotClip' }
if ($At) { $gameArgs += "-ShotAt=$At" }
if ($NoStreet) { $gameArgs += '-NoStreet' }
if ($Seq -gt 0) { $gameArgs += "-ShotSeq=$Seq"; $gameArgs += "-ShotMove=$($Move.ToString([Globalization.CultureInfo]::InvariantCulture))" }
$gameArgs += $Extra
if ($Turn -ne 0) { $gameArgs += "-ShotTurn=$($Turn.ToString([Globalization.CultureInfo]::InvariantCulture))" }
if ($Path) {
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $gameArgs += "-ShotPath=`"$Path`""; $gameArgs += "-ShotPathSpeed=$($PathSpeed.ToString($inv))"; $gameArgs += "-ShotPathDelay=$($PathDelay.ToString($inv))"
    $out = Join-Path $root "unreal\SingaporeRTX\Saved\Screenshots\$($Name)_t00.png"
    Get-ChildItem (Split-Path $out) -Filter "$($Name)_t*.png" -ErrorAction SilentlyContinue | Remove-Item
}
if ($Exec) { $gameArgs += "-ShotExec=`"$Exec`"" }
$p = Start-Process $editor -PassThru -ArgumentList $gameArgs
if (-not $p.WaitForExit(($MaxWait + 600) * 1000)) { $p.Kill(); throw "Le jeu ne s'est pas fermé à temps" }
if (-not (Test-Path $out)) { throw "Pas de capture produite : voir unreal\SingaporeRTX\Saved\Logs\SingaporeRTX.log" }
$out
