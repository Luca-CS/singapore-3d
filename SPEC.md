# Singapore 3D : spécification v4

**Depuis le 22/12/2026, le produit est la version web générée.** Google Photorealistic 3D Tiles et Unreal sont abandonnés pour ce produit, sur décision de l'utilisateur (« si besoin switch totalement et abandonne les Google Tiles »). La référence de niveau est bikenyc.netlify.app, pour les idées et le niveau d'exigence seulement : ni code, ni ressources, ni nom repris.

## 0. Singapour, version web (direction actuelle)

**Ce que c'est** : on parcourt toute l'île à vélo ou en vol libre, dans une ville entièrement générée depuis les données ouvertes.

**Pourquoi ce choix** : la ville nous appartient (sol, bâtiments, arbres et eau sont des objets séparés), aucune tuile ne se charge en tournant la tête, et la géométrie a plusieurs niveaux de détail.

| Sujet | Choix |
|---|---|
| Moteur | three.js 0.188, WebGPU, matériaux TSL |
| Monde | 22 237 cellules de 256 m, 397 Mo, fabriquées hors ligne par `web/pipeline/build-world.mjs` |
| Bâtiments | 166 000 volumes OpenStreetMap, 15 familles (shophouse, HDB, condo, tour de verre…), pièces visibles derrière les vitres |
| Niveaux de détail | détail complet à 150 m, cellules proches à 720 m, ville lointaine jusqu'à 16 km (qualité « haute ») |
| Monuments | 13, modélisés à la main dans `web/src/landmarks.js` sur leurs emprises OpenStreetMap |
| Édifices connus | tours du centre, églises, hôtels et musées remodelés dans `web/src/towers.js` d'après des photos libres, créditées dans `docs/REFERENCES.md` |
| Quartiers | couleurs, volets, ornements et programmes HDB propres à chaque quartier dans `web/src/quarters.js` |
| Vie au sol | passants articulés, clients attablés, vendeurs, livreurs, visages modelés, boutiques typées, vitrines animées, rideaux et étals qui suivent les heures d'ouverture (`people.js`, `head.js`, `street.js`, `hours.js`) |
| Lumière | cycle jour et nuit, 3 cascades d'ombre, lumière indirecte par sondes, reflets de la vraie ville dans les vitres et le sol mouillé, exposition adaptée, occlusion ambiante, miroir d'eau, lampadaires, pluie ; détails et coûts dans `docs/RENDU.md` |
| Textures | calculées par `web/pipeline/build-textures.mjs`, aucune photo |
| À distance | le PC dessine et envoie une vidéo HEVC par WebRTC, le téléphone affiche, dessine l'interface et renvoie les gestes (`flux.js`, `tel.js`, `play/flux.mjs`) ; choix, sources et mesures dans `docs/FLUX.md` |

**Données** : OpenStreetMap (ODbL, attribution dans Échap > Sources) ; trees.sg, sans licence ouverte explicite, donc **usage personnel, données non redistribuées**. Le dossier `data/` et le dossier `Builds/` ne sont ni versionnés ni publiés. Mettre le jeu en ligne demande d'abord de retirer ou de remplacer les arbres de trees.sg.

**Budget** (RTX 2070 Super, 1600×900, qualité haute) : 72 images/s au moins, aucun à-coup de plus de 50 ms en roulant.

**Contrôles de rendu, toujours en mouvement** (`web/tools/`) :
- `ride.mjs` : trajet automatique, temps d'image, à-coups, compilations tardives ;
- `flicker.mjs` : scintillement, image par image ;
- `dups.mjs` : façades superposées dans les données ;
- `ui.mjs` et `features.mjs` : menus, photo, son, manette, collisions ;
- `tactile.mjs` : les mêmes gestes au doigt, sur un téléphone simulé ;
- `flux.mjs` : jeu à distance, avec un téléphone et une liaison mobile simulés (débit, délai, gigue, pertes, coupures) ;
- `load.mjs` : temps de chargement ;
- `shot.mjs` et `sheet.mjs` : captures.

**Commandes** (dans `web/`) : `npm run world`, `npm run textures`, `npm run dev`, `npm run release`. La version jouable est dans `Builds/Web/`, on la lance avec `Jouer.cmd`. `Partager.cmd` la rend jouable depuis ses propres appareils par Tailscale, sans rien publier sur Internet. `Telephone.cmd` fait de même en vidéo : c'est le PC qui dessine.

---

# Ancien plan (v3, Unreal et tuiles Google) : archivé

Conservé pour mémoire. L'exécutable Unreal reste jouable dans `Builds/Windows/`. Les règles du §2 s'appliquent dès qu'une tuile Google est utilisée.

---

## 1. Principe visuel

- **Les tuiles Google** donnent la forme réelle de toute l'île : silhouette, façades, monuments. C'est la couche « loin et en hauteur ».
- **La couche « rue »**, reconstruite depuis l'open data, est posée **par-dessus** les tuiles dans un rayon d'environ 500 m autour de la caméra : chaussée PBR (matériaux qui réagissent à la lumière), marquages, trottoirs, arbres en vraie 3D, mobilier urbain, lampadaires qui éclairent, voitures, bus, MRT, piétons. C'est ce qui rapproche le rendu d'un jeu au ras du sol.
- **Les tuiles sont découpées** (clipping, §4f) là où la couche rue les remplace : chaussées, eau, couronnes d'arbres. On ne voit donc plus les voitures figées ni les arbres « en bouillie » sous nos objets.
- **L'éclairage de niveau jeu AAA** (Lumen, MegaLights, nuages volumétriques, DLSS) unifie le tout, de jour comme de nuit.

**Résultat visé** : en survol, mieux que Google Earth et proche de MSFS. Au ras du sol, un rendu de jeu vidéo sur les rues, avec les vraies façades de Singapour autour.

## 2. Contraintes légales (conditions Google Map Tiles)

Ces règles ne se négocient pas, même pour un usage perso :
- ✅ **Superposer nos propres objets 3D** sur les tuiles, à condition qu'ils ne soient **pas dérivés** des tuiles. Toute la couche rue vient donc d'**OSM, NParks, LTA, URA ou de modèles gratuits**, jamais des tuiles.
- ❌ Créer des modèles 3D, des Gaussian splats ou des maillages à partir des tuiles ou de leurs rendus.
- ❌ Analyse d'image, interprétation par machine, détection d'objets sur les tuiles. Donc pas d'IA appliquée aux rendus des tuiles, ni de « photo mode IA ».
- ❌ Précharger, stocker ou mettre en cache les tuiles hors du cache normal du moteur. Pas de mode hors ligne.
- ✅ **Découper les tuiles** (clipping) pour retirer les arbres « en bouillie », les voitures figées ou l'eau plate : les conditions ne l'interdisent pas explicitement, **décision de l'utilisateur : le clipping fait partie du projet** (§4f). Garde-fous : les zones découpées viennent **uniquement de l'open data** (OSM, NParks, URA), jamais d'une analyse des tuiles ; on ne fait que masquer au rendu, rien n'est extrait ni stocké ; le clipping se coupe d'une touche.
- ✅ Attribution : logo « Google Maps » plus les crédits de chaque tuile, toujours visibles. Dans une scène hybride, il faut indiquer quelle partie vient de Google.

Par défaut, le ré-éclairage et les shaders appliqués aux tuiles au moment du rendu sont considérés comme autorisés : les conditions n'en parlent pas, et ce n'est qu'un rendu, sans extraction.

## 3. Décisions communes (inchangées depuis la v2)

- **Zone** : toute l'île, streamée.
- **Vol créatif** : déplacement horizontal en ZQSD/WASD (AZERTY et QWERTY via la position physique des touches), Espace/Shift pour monter et descendre, Ctrl pour un sprint ×4, molette pour la vitesse sur une échelle log de 2 à 1 500 m/s, inertie légère, pas de roulis, verticale locale.
- **Collisions** : sol et bâtiments, avec glissement le long des surfaces. Au-dessus de 300 m/s, seul le sol reste actif. Repoussé vers le haut si on est coincé.
- **Téléportations 1–9** : MBS, Gardens by the Bay, Merlion, Orchard, Chinatown, Clarke Quay, Jewel Changi, Sentosa, Bukit Timah. **Spawn** au-dessus de la baie à 250 m, 18:15 SGT.
- **Heure** : réglable de 00:00 à 23:59 SGT, `[` `]` pour ±30 min, avec le vrai soleil et la vraie lune.
- **Brume tropicale**, **nuit éclairée**.
- **HUD** : minimap + nom du quartier (`sous-zone · planning area`, URA 2019). `F1` cache le HUD, `F2` fait une capture, `Échap` ouvre la pause (heure, qualité, sensibilité).
- **Token Cesium ion** : en local seulement, jamais commité.

## 4. Singapore RTX : pile UE5

| Brique (gratuite) | Usage |
|---|---|
| **Cesium for Unreal** | Tuiles Google via ion (asset 2275207), géoréférence centrée sur Singapour, maillages physiques pour les collisions |
| **Sky Atmosphere + Volumetric Cloud + Exponential Height Fog** | Ciel physique, cumulus tropicaux volumétriques avec ombres sur la ville, brume humide, lueur urbaine la nuit |
| **Lumen** (GI + réflexions) | Éclairage global de la couche rue. Les tuiles sont exclues de la scène Lumen si elles causent des artefacts (problème connu) |
| **MegaLights** (bêta) | Des milliers de lumières qui projettent de vraies ombres : lampadaires, phares, intérieurs des bus et rames, monuments |
| **Substrate** (production) | Matériaux PBR : asphalte mouillé ou sec, carrosseries, vitres |
| **PCG** (production) | Placement procédural depuis les données : arbres, mobilier, lampadaires, marquages |
| **Megascans + Megaplants** (gratuits depuis novembre 2026) | Végétation tropicale, sols, détails urbains |
| **Nanite** (+ Nanite Foliage, expérimental) | Géométrie dense de la couche rue et des arbres |
| **City Sample Vehicles** (gratuit, licence UE uniquement) + **Mass AI / MassTraffic** | Voitures et trafic |
| **City Sample crowd** (Mass Crowd) | Piétons |
| **Plugin NVIDIA DLSS** (super-résolution, compatible RTX 20) | Performance. Repli : TSR |
| **Unreal MCP officiel d'Epic** | Permet à Claude de piloter l'éditeur (placer des objets, régler la lumière, créer des matériaux, lancer des tests) |

### 4a. Matériau des tuiles Google
- Partir du matériau Cesium **non éclairé**, et en faire un **matériau maison** :
  - texture traitée comme un albédo approximatif ;
  - assombrissement et teinte selon la hauteur du soleil ;
  - **fenêtres procédurales** la nuit (façades verticales au-dessus de 4 m, grille de 3,5 × 3,2 m, environ 35 % allumées, émissives).
- **Tester le mode éclairé** (« Generate Smooth Normals ») : garder seulement si les artefacts en grille sont acceptables.

### 4b. Couche rue (rayon d'environ 500 m, streamée par cellules de 250 m)
- **Routes** : les voies OSM deviennent des splines, avec maillages de chaussée, nombre de voies et marquages **singapouriens** (on roule à gauche, double ligne jaune, zébras, cases jaunes aux carrefours), trottoirs et bordures. Posées à +0,15 m au-dessus des tuiles, avec la hauteur mesurée par traçage de rayon sur les tuiles au chargement de la cellule. Les viaducs et autoroutes utilisent `bridge` / `layer`.
- **Arbres** :
  - priorité au jeu de données **NParks TreesSG** (plus de 500 000 arbres avec leur espèce) s'il est téléchargeable en bloc ;
  - sinon les `natural=tree` d'OSM, plus le PCG le long des routes et dans les parcs ;
  - **espèces tropicales** (rain tree, angsana, palmiers, tembusu) en Megascans ou Megaplants.
- **Mobilier** : lampadaires au modèle singapourien (§4c), feux tricolores aux `highway=traffic_signals`, abribus aux arrêts LTA ou OSM, barrières, panneaux.
- **Eau** : les polygones OSM (mer, baie, rivière, réservoirs) deviennent une surface d'eau UE avec vagues et réflexions Lumen/SSR. Marina Bay reflète la skyline.

### 4c. Nuit
- **Lampadaires** : environ tous les 30 m le long des routes (selon leur catégorie), en vraies lumières **MegaLights** avec ombres, teintes LED et sodium.
- **Monuments** : éclairages d'accent placés à la main pour MBS, les Supertrees, l'ArtScience Museum, le Helix Bridge, le Merlion, le Flyer et l'Esplanade.
- **Véhicules** : phares et feux arrière en vraies lumières, intérieurs des bus et rames éclairés.
- Les fenêtres procédurales des tuiles (§4a), plus étoiles et lune.

### 4d. Vie urbaine
| Élément | Source | Détail |
|---|---|---|
| **Voitures** | City Sample Vehicles + MassTraffic, sur un graphe routier construit depuis OSM | Conduite **à gauche**, densité selon la catégorie de route, feux respectés si faisable, phares la nuit |
| **Bus** | Les lignes `route=bus` d'OSM (sans clé API) ; LTA DataMall en option | Modèle de bus à impériale aux couleurs SBS/SMRT. Pas de modèle gratuit garanti : il faudra un modèle maison simple si besoin |
| **MRT** | Les lignes `railway=subway/light_rail` d'OSM, **portions aériennes seulement** | Rames suivant les rails, livrée générique de la ligne. Modèle maison simple |
| **Piétons** | City Sample crowd | **Faible densité**, CBD, Orchard et Chinatown seulement, dans un rayon de 150 m, avec des niveaux de détail agressifs. **Premier élément sacrifié** si la VRAM ne suit pas |

### 4e. Budget performance (2070 Super, 8 Go)
- Cible : **1440p avec DLSS Qualité**, 45–60 fps de jour et au moins 40 fps de nuit au-dessus et dans le CBD.
- **Ordre de sacrifice** : piétons → densité du trafic → rayon de la couche rue → réflexions Lumen en matériel → qualité des nuages.
- Un seul mode « RTX ». Le mode « Laptop », c'est le produit web.

### 4f. Découpe des tuiles (clipping)
But : faire disparaître des tuiles ce que la couche rue remplace, pour que nos objets ne se superposent plus à leurs « fantômes » (arbres en bouillie, voitures figées, eau plate et texturée).

- **Outil** : `UCesiumPolygonRasterOverlay` de Cesium for Unreal, alimenté par des `ACesiumCartographicPolygon` générés depuis `data/`. Le matériau maison des tuiles (§4a) garde la couche de clipping de Cesium. `ExcludeSelectedTiles` est désactivé sauf pour les zones entièrement remplacées.
- **Ce qu'on découpe, par priorité** :
  1. **Chaussées** : corridors des routes OSM (largeur selon le nombre de voies + trottoirs), dans le rayon de la couche rue seulement. Retire les voitures figées ; notre chaussée PBR, nos bordures et nos trottoirs prennent la place.
  2. **Eau** : polygones OSM de la baie, de la rivière et des réservoirs. L'eau UE réfléchissante (§4b, jalon 6) remplace l'eau des tuiles. Pas de limite de rayon : l'eau est un gros gain visuel en survol.
  3. **Arbres** : empreinte de la couronne (rayon selon l'espèce) autour de chaque arbre que nous plaçons, plus un patch de sol (pelouse, terre) pour combler le trou. Les parcs entiers ne sont découpés que si leur sol est entièrement reconstruit.
- **Streaming** : les polygones suivent les cellules de 250 m de la couche rue et sont fusionnés par cellule pour limiter leur nombre. Hors rayon, on ne découpe que l'eau.
- **Pas de trou visible** : on ne découpe une zone qu'une fois son remplaçant chargé ; sinon on voit le vide sous les tuiles.
- **Interrupteur** : touche `C` pour couper ou remettre le clipping (comparaison avant/après), et réglage par catégorie dans le menu pause.
- **Données** : `data-pipeline` produit `clip/roads`, `clip/water` et `clip/trees` par cellule (§5).

## 5. Données partagées (`data-pipeline/` → `data/`)

Ce sont des scripts Node qui produisent du GeoJSON ou du JSON découpé en cellules. Ils sont réutilisés par UE5 (import C++ au runtime) et par le web.

| Jeu | Source (licence ouverte) |
|---|---|
| Routes, voies, carrefours, feux, viaducs | OSM via Overpass (ODbL) |
| Eau (mer, baie, rivière, réservoirs) | OSM : land polygons + `natural=water` |
| Arbres | NParks (Singapore Open Data Licence) si disponible, sinon OSM |
| Quartiers (planning areas + subzones) | URA Master Plan 2019, data.gov.sg |
| Arrêts et lignes de bus | OSM (LTA DataMall en option) |
| Lignes MRT et portions aériennes | OSM |
| Contour de l'île (minimap) | OSM |
| Zones de clipping (chaussées, eau, couronnes d'arbres) | Dérivées des jeux ci-dessus, jamais des tuiles (§4f) |

**Les données OSM sont crédités dans l'interface (« © OpenStreetMap contributors »).**

## 6. Contrôles et HUD dans UE5
- **Pawn C++** : vol (§3), collisions par sweep sphérique sur les maillages physiques Cesium et la couche rue, Enhanced Input.
- **UMG** : minimap (rendue depuis les données, pas les tuiles), nom du quartier, menu pause, crédits Google et OSM.

## 7. Structure du repo
```
singapore-3d/
  SPEC.md
  docs/KICKOFF-RTX.md      brief de démarrage pour la session sur le PC RTX
  data-pipeline/           scripts Node (Overpass, data.gov.sg, NParks)
  data/                    sorties générées (gitignored, régénérables)
  unreal/SingaporeRTX/     projet UE5 C++ (Git LFS pour .uasset/.umap)
  web/                     produit laptop (three.js)
```

## 8. Ce que tu dois faire toi-même sur le PC RTX

Je ne peux faire aucune de ces étapes : elles demandent des comptes, des connexions ou ton accord.
1. Installer **l'app Claude** et activer **Remote Control** (pour que je puisse envoyer des messages à la session depuis le laptop).
2. Installer **Epic Games Launcher**, te connecter avec ton compte Epic, puis installer **Unreal Engine 5.x** (dernière version stable).
3. Installer **Visual Studio 2022 Community**, avec la charge de travail « Développement de jeux en C++ ».
4. Sur **Fab** (connecté à Epic), ajouter à ta bibliothèque : **Cesium for Unreal**, **City Sample Vehicles**, **City Sample** (pour MassTraffic et la foule), et les Megascans nécessaires.
5. Récupérer le **token Cesium ion** (asset Google Photorealistic 3D Tiles ajouté) et le mettre dans un fichier local non commité.
6. Plugin **DLSS** : l'installer depuis NVIDIA (Fab ou developer.nvidia.com, à vérifier).

## 9. Jalons UE5

| # | Jalon | C'est fini quand… |
|---|---|---|
| 1 | Socle | Projet C++ qui compile, Cesium + tuiles Google, géoréférence Singapour, ciel, nuages et brume, Unreal MCP actif |
| 2 | Vol | Pawn complet (§3), collisions avec les tuiles, téléportations 1–9 |
| 3 | Heure + tuiles | Cycle jour/nuit, matériau maison des tuiles (assombrissement et fenêtres, couche de clipping conservée), monuments éclairés, premier test de clipping sur un polygone fait main |
| 4 | Données | `data-pipeline` produit toutes les données du §5 |
| 4b | Compléments | Arbres TreesSG importés depuis `cheeaun/exploretrees-sg` (licence et fraîcheur vérifiées) ; rez-de-chaussée procéduraux prototypés (§9a) |
| 5 | Couche rue | Routes, marquages et trottoirs posés correctement, lampadaires MegaLights, arbres tropicaux |
| 5b | Clipping | Chaussées et couronnes d'arbres découpées sous la couche rue, streamées par cellule, sans trou visible, touche `C` pour comparer (§4f) |
| 6 | Eau | Baie et rivière réfléchissantes, eau des tuiles découpée |
| 7 | Voitures | Trafic à gauche sur le réseau OSM, phares la nuit |
| 8 | Bus + MRT | Bus sur de vraies lignes, rames sur les viaducs |
| 9 | Piétons | Foule légère dans le CBD, Orchard et Chinatown, dans le budget de VRAM |
| 10 | HUD + perf | Minimap, quartiers, pause, crédits, DLSS, objectifs du §4e tenus |

### 9a. Compléments (après le jalon 4)
Aucune alternative gratuite ne fait mieux que les tuiles Google sur Singapour (OneMap 3D de la SLA n'est pas téléchargeable, HDB 3D n'est qu'en LOD1, la photogrammétrie commerciale est payante). Les compléments visent donc le point faible de Google, le ras du sol :
- **Arbres** : l'extrait complet de TreesSG publié dans les releases GitHub `cheeaun/exploretrees-sg` (position et espèce). Vérifier sa licence et sa date avant import. Il remplace le repli OSM du §5 s'il est exploitable. Les arbres remarquables (Heritage Trees, data.gov.sg) servent de complément.
- **Rez-de-chaussée procéduraux** : devantures, galeries couvertes (*five-foot ways*) et arcades générées par PCG sur les emprises de bâtiments OSM (et HDB 3D pour les immeubles HLM). Rien n'est dérivé des tuiles (§2). Gros chantier : prototype sur Chinatown avant de généraliser.
- **Bus et MRT** : aucun modèle singapourien gratuit trouvé, le modèle maison du §4d reste la règle.

**Test visuel** : 4 points de vue capturés avec F2 (MBS à 18:15, Orchard Road au sol à 12:00, Supertrees à 22:00, île vue de Bukit Timah à 7:00), comparés à Google Earth.

## 10. Risques

- **Tuiles et Lumen** : les tuiles sont non éclairées par défaut ; en mode éclairé, artefacts en grille et soucis connus avec Lumen. Repli : tuiles non éclairées avec notre propre matériau.
- **Superposition rue / tuiles** : décalages OSM, routes qui flottent ou s'enterrent, viaducs complexes. Les objets figés dans les tuiles (arbres en bouillie, voitures garées) sont retirés par le clipping (§4f).
- **Clipping** : trous visibles si une zone est découpée avant que son remplaçant soit chargé, bords nets entre tuile et couche rue, coût des polygones nombreux (fusion par cellule). Les conditions Google ne l'interdisent pas explicitement, mais ne l'autorisent pas non plus : c'est un choix assumé de l'utilisateur pour un usage perso.
- **Bêta et expérimental** : MegaLights, Nanite Foliage et takram (web) ne sont pas finalisés.
- **8 Go de VRAM** : tuiles, Nanite, foule et Lumen ensemble, c'est serré (voir l'ordre de sacrifice au §4e).
- **Modèles** : pas de bus à impériale SBS ni de rame MRT gratuits garantis, il faudra des modèles maison simples. Les véhicules City Sample sont américains : volant à gauche, alors que Singapour roule à gauche avec le volant à droite.
- **NParks** : le téléchargement en bloc du jeu TreesSG n'est pas confirmé (repli : OSM + procédural).

## 11. Singapore Web (laptop)

C'est la **spec v2 en mode Laptop**, développée après UE5. Elle réutilise `data/`.
- **Moteur** : three.js + 3DTilesRenderer (`CesiumIonAuthPlugin`) + @takram/three-atmosphere (ciel physique, perspective aérienne, soleil, lune, étoiles) + pmndrs postprocessing (bloom léger, AgX, SMAA).
- **Tuiles** : erreur d'écran de 20, résolution de rendu 0,75×, objectif 30 fps.
- **Nuit** : fenêtres procédurales dans le shader des tuiles, lampadaires en halos émissifs (sans lumière projetée), monuments en émissif.
- **Pas de couche rue** : pas de nuages volumétriques, d'eau réfléchissante, d'AO, de trafic ni de foule.
- **Mêmes contrôles, collisions** (raycast BVH), **HUD et téléportations**. Lancement par `npm run dev` en local.
