# Capture automatique d'un point de vue : lance le jeu, attend le chargement des tuiles, capture, quitte.
# Exemple : .\shot.ps1 -View 1 -Hour 18.25 -Name mbs-1815
param(
    [int]$View = 0,            # 0 = spawn, 1..9 = téléportations
    [double]$Hour = 18.25,     # heure SGT décimale
    [string]$Name = "AutoShot",
    [int]$MaxWait = 240,
    [string]$Exec = "",        # commandes console de diagnostic, séparées par « ; »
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
if ($Exec) { $gameArgs += "-ShotExec=`"$Exec`"" }
$p = Start-Process $editor -PassThru -ArgumentList $gameArgs
if (-not $p.WaitForExit(($MaxWait + 600) * 1000)) { $p.Kill(); throw "Le jeu ne s'est pas fermé à temps" }
if (-not (Test-Path $out)) { throw "Pas de capture produite : voir unreal\SingaporeRTX\Saved\Logs\SingaporeRTX.log" }
$out
