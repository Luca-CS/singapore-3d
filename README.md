# Singapore 3D

Singapour à vélo ou en vol libre, dans le navigateur. Toute l'île est générée depuis des données ouvertes, sans tuiles Google.

**Jouer** : `Builds/Web/Jouer.cmd` (Chrome ou Edge, et Node.js). **Sur téléphone, à distance** : `Builds/Web/Telephone.cmd`, voir [docs/FLUX.md](docs/FLUX.md).

**Développer**, dans `web/` :

| Commande | Effet |
|---|---|
| `npm run dev` | serveur de développement, port 5199 |
| `npm run world` | refabrique la ville depuis `data/web/raw` (environ 3 minutes) |
| `npm run textures` | recalcule les matériaux |
| `npm run release` | met à jour la version jouable dans `Builds/Web` |

Choix techniques et limites : [SPEC.md](SPEC.md), [docs/BUGS.md](docs/BUGS.md). L'ancienne version Unreal est dans `unreal/`.

Données : © les contributeurs d'OpenStreetMap (ODbL). Arbres : trees.sg, pour un usage personnel. `data/` et `Builds/` ne sont pas redistribués.
