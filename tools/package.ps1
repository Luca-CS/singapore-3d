# Produit la version jouable de Singapore RTX dans Builds\Windows (build Development packagée).
# La nouvelle build est préparée à part, puis remplace l'ancienne seulement si tout a réussi :
# Builds\Windows contient donc toujours une version qui se lance.
param(
    [string]$EngineDir = "F:\Epic Games\UE_5.8",
    [string]$Config = "Development"
)
$ErrorActionPreference = "Stop"
$root    = Split-Path $PSScriptRoot -Parent
$project = Join-Path $root "unreal\SingaporeRTX\SingaporeRTX.uproject"
$staging = Join-Path $root "Builds\_staging"
$final   = Join-Path $root "Builds\Windows"
$secrets = Join-Path $root "unreal\SingaporeRTX\Config\Secrets.local.ini"

if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }

& "$EngineDir\Engine\Build\BatchFiles\RunUAT.bat" BuildCookRun "-project=$project" `
    -platform=Win64 "-clientconfig=$Config" -build -cook -stage -pak -archive `
    "-archivedirectory=$staging" -nop4 -utf8output -unattended -NoCodeSign `
    "-ubtargs=-NoHotReloadFromIDE"   # comme tools/build.ps1 : ne pas bloquer si un éditeur tourne déjà
if ($LASTEXITCODE -ne 0) { throw "Échec du packaging (code $LASTEXITCODE) : l'ancienne version jouable est conservée." }

$built = Get-ChildItem $staging -Directory | Select-Object -First 1
if (-not $built -or -not (Test-Path (Join-Path $built.FullName "SingaporeRTX.exe"))) { throw "SingaporeRTX.exe introuvable dans $staging" }

# Le token reste local : copié à côté de la build, jamais versionné (Builds\ est ignoré par git).
$cfg = Join-Path $built.FullName "SingaporeRTX\Config"
New-Item -ItemType Directory -Force $cfg | Out-Null
if (Test-Path $secrets) { Copy-Item $secrets $cfg -Force } else { Write-Warning "Secrets.local.ini absent : la build n'affichera pas les tuiles." }

# Données ouvertes précalculées (data-pipeline) : lues dans <build>\SingaporeRTX\Data, sans data\raw.
$data = Join-Path $root "data"
if (Test-Path (Join-Path $data "manifest.json")) {
    $dest = Join-Path $built.FullName "SingaporeRTX\Data"
    New-Item -ItemType Directory -Force $dest | Out-Null
    Get-ChildItem $data | Where-Object { $_.Name -ne "raw" } | ForEach-Object { Copy-Item $_.FullName $dest -Recurse -Force }
} else { Write-Warning "data\manifest.json absent : la build n'aura ni couche rue ni trafic (lancer data-pipeline)." }

# Version en cours d'utilisation (jeu lancé) : on ne touche pas à ses fichiers, la nouvelle
# version attend à côté et remplacera l'ancienne au prochain empaquetage, jeu fermé.
$running = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($final, [StringComparison]::OrdinalIgnoreCase) }
if ($running) {
    $next = "$final-next"
    if (Test-Path $next) { Remove-Item -Recurse -Force $next }
    Move-Item $built.FullName $next
    Remove-Item -Recurse -Force $staging
    Write-Warning "Le jeu tourne depuis $final : nouvelle version posée dans $next\SingaporeRTX.exe"
    return
}
if (Test-Path $final) { Remove-Item -Recurse -Force $final }
Move-Item $built.FullName $final
Remove-Item -Recurse -Force $staging
Write-Host "Version jouable prête : $final\SingaporeRTX.exe"
