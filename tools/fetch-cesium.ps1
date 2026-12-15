# Télécharge Cesium for Unreal (release GitHub officielle) dans le dossier Plugins du projet.
# Le plugin n'est pas versionné (binaire, ~1,2 Go) : relancer ce script sur chaque machine.
param(
    [string]$Version = "v2.32.0",
    [string]$UE = "58",
    [string]$Sha256 = "9d87774452fa89e4a024958eb8d06a0ffcbeb31f03d66ba9dddcb208d7d58885"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$plugins = Join-Path $root "unreal\SingaporeRTX\Plugins"
$dest = Join-Path $plugins "CesiumForUnreal"
$name = "CesiumForUnreal-$UE-$Version.zip"
$tmp = Join-Path ([IO.Path]::GetTempPath()) "cesium-$Version-$UE"
New-Item -ItemType Directory -Force $tmp | Out-Null
$zip = Join-Path $tmp $name

if (-not (Test-Path $zip)) {
    gh release download $Version -R CesiumGS/cesium-unreal -p $name -D $tmp
}
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $Sha256) { throw "Somme SHA256 inattendue pour $name : $hash" }

$extract = Join-Path $tmp "x"
if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
Expand-Archive $zip -DestinationPath $extract
$uplugin = Get-ChildItem $extract -Recurse -Filter CesiumForUnreal.uplugin | Select-Object -First 1
if (-not $uplugin) { throw "CesiumForUnreal.uplugin introuvable dans l'archive" }

if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
New-Item -ItemType Directory -Force $plugins | Out-Null
Move-Item $uplugin.Directory.FullName $dest
Remove-Item -Recurse -Force $extract
"Cesium for Unreal $Version (UE $UE) installé dans $dest"

# Correctif local : retrait des collisions des tuiles étalé sur plusieurs images (docs/BUGS.md, S11).
python (Join-Path $PSScriptRoot "patch-cesium.py")
if ($LASTEXITCODE -ne 0) { throw "Correctif Cesium non appliqué" }
