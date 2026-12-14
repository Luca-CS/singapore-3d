# Monte le niveau /Game/Maps/Singapore sans ouvrir l'éditeur (script Python dans unreal/SingaporeRTX/Scripts).
param([string]$EngineDir = "F:\Epic Games\UE_5.8")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "unreal\SingaporeRTX\SingaporeRTX.uproject"
$script = Join-Path $root "unreal\SingaporeRTX\Scripts\setup_level.py"
$editor = Join-Path $EngineDir "Engine\Binaries\Win64\UnrealEditor-Cmd.exe"

& $editor $project -run=pythonscript "-script=$script" -unattended -nop4 -nosplash -stdout -FullStdOutLogOutput
if ($LASTEXITCODE -ne 0) { throw "Échec du montage du niveau (code $LASTEXITCODE)" }
