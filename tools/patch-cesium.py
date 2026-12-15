"""Correctif local de Cesium for Unreal 2.32 : retrait des collisions étalé sur plusieurs images.

Usage : python tools/patch-cesium.py   (idempotent ; fetch-cesium.ps1 l'appelle après l'installation)

Pourquoi. Quand la vue change d'un coup (virage), des dizaines de tuiles quittent la sélection.
Cesium leur retire leur collision dans la même image (SetCollisionEnabled(NoCollision) détruit les
corps physiques Chaos) : 81 ms mesurés avec Unreal Insights sur le trajet du CBD (docs/BUGS.md, S11).
Le correctif met ces tuiles en file et en traite au plus 2 ms par image. Une tuile de nouveau
affichée entre-temps est sautée : sa collision reste (et SetCollisionEnabled(QueryAndPhysics)
sur une tuile déjà en collision ne coûte rien).
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "unreal/SingaporeRTX/Plugins/CesiumForUnreal/Source/CesiumRuntime/Private/Cesium3DTileset.cpp"
MARK = "// Singapore RTX: deferred tile collision removal"

EDITS = [
    # 1. File d'attente par jeu de tuiles et traitement budgété, juste après removeCollisionForTiles.
    ("""void removeCollisionForTiles(
    const std::unordered_set<Cesium3DTilesSelection::Tile::ConstPointer>&
        tiles) {""",
     """// Singapore RTX: budgeted removal (tools/patch-cesium.py).
void removeCollisionBudgeted(
    const void* Owner,
    const std::unordered_set<Cesium3DTilesSelection::Tile::ConstPointer>&
        fadingOut,
    const std::vector<Cesium3DTilesSelection::Tile::ConstPointer>& rendered,
    double BudgetMs) {
  TRACE_CPUPROFILER_EVENT_SCOPE(Cesium::RemoveCollisionBudgeted)
  std::vector<Cesium3DTilesSelection::Tile::ConstPointer>& Queue =
      GSingaporePendingCollisionRemoval.FindOrAdd(Owner);
  Queue.insert(Queue.end(), fadingOut.begin(), fadingOut.end());
  if (Queue.empty()) {
    return;
  }
  const std::unordered_set<const Cesium3DTilesSelection::Tile*> Shown = [&] {
    std::unordered_set<const Cesium3DTilesSelection::Tile*> S;
    S.reserve(rendered.size());
    for (const auto& T : rendered) S.insert(T.get());
    return S;
  }();
  const double Start = FPlatformTime::Seconds();
  size_t Done = 0;
  for (; Done < Queue.size(); ++Done) {
    if ((FPlatformTime::Seconds() - Start) * 1000.0 > BudgetMs) {
      break;
    }
    const Cesium3DTilesSelection::Tile::ConstPointer& pTile = Queue[Done];
    if (!pTile || Shown.count(pTile.get())) {
      continue;
    }
    const std::vector<Cesium3DTilesSelection::Tile::ConstPointer> One{pTile};
    forEachRenderableTile(
        One,
        [](const Cesium3DTilesSelection::Tile::ConstPointer& /*pTile*/,
           UCesiumGltfComponent* pGltf) {
          pGltf->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        });
  }
  Queue.erase(Queue.begin(), Queue.begin() + Done);
}

[[maybe_unused]] void removeCollisionForTiles(
    const std::unordered_set<Cesium3DTilesSelection::Tile::ConstPointer>&
        tiles) {"""),
    # 2. L'appel dans Tick.
    ("""  removeCollisionForTiles(pResult->tilesFadingOut);
  removeVisibleTilesFromList(""",
     """  removeCollisionBudgeted(
      this,
      pResult->tilesFadingOut,
      pResult->tilesToRenderThisFrame,
      2.0); // Singapore RTX (tools/patch-cesium.py)
  removeVisibleTilesFromList("""),
    # 3. Vider la file quand le jeu de tuiles natif est détruit (elle retient des tuiles).
    ("""  if (this->_cesiumViewExtension) {
    this->_cesiumViewExtension = nullptr;
  }
""",
     """  if (this->_cesiumViewExtension) {
    this->_cesiumViewExtension = nullptr;
  }
  GSingaporePendingCollisionRemoval.Remove(this); // Singapore RTX
"""),
    # 0. La file, déclarée avant DestroyTileset qui la vide.
    ("""void ACesium3DTileset::DestroyTileset(bool bForce /*= false*/) {""",
     MARK + """ over several frames (tools/patch-cesium.py).
static TMap<const void*, std::vector<Cesium3DTilesSelection::Tile::ConstPointer>>
    GSingaporePendingCollisionRemoval;

void ACesium3DTileset::DestroyTileset(bool bForce /*= false*/) {"""),
]


def main():
    raw = SRC.read_bytes().decode("utf-8")
    crlf = "\r\n" in raw
    text = raw.replace("\r\n", "\n")
    if MARK in text:
        print("Cesium : correctif déjà appliqué")
        return
    for old, new in EDITS:
        if text.count(old) != 1:
            sys.exit(f"Cesium : motif introuvable ou ambigu, correctif non appliqué :\n{old[:120]}")
        text = text.replace(old, new)
    if crlf:
        text = text.replace("\n", "\r\n")
    SRC.write_bytes(text.encode("utf-8"))
    print("Cesium : correctif appliqué (retrait des collisions étalé)")


if __name__ == "__main__":
    main()
