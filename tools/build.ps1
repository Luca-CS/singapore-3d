# Compile la cible éditeur de Singapore RTX en ligne de commande (UnrealBuildTool).
param(
    [string]$EngineDir = "F:\Epic Games\UE_5.8",
    [string]$Target = "SingaporeRTXEditor",
    [string]$Configuration = "Development"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "unreal\SingaporeRTX\SingaporeRTX.uproject"
$buildBat = Join-Path $EngineDir "Engine\Build\BatchFiles\Build.bat"
if (-not (Test-Path $buildBat)) { throw "Build.bat introuvable : $buildBat" }

& $buildBat $Target Win64 $Configuration "-Project=$project" -WaitMutex -NoHotReloadFromIDE
if ($LASTEXITCODE -ne 0) { throw "Échec de la compilation (code $LASTEXITCODE)" }
"Compilation OK : $Target $Configuration"
