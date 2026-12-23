# Bugs et causes racines

Mis à jour le 14/12/2026, après une session de jeu réelle sur la version packagée (`Builds\Windows\SingaporeRTX.exe`).

Règle de travail : on regroupe les symptômes par **cause racine**. On ne corrige pas symptôme par symptôme. Chaque correction se vérifie sur la version packagée, avec une capture fixe **et** une rafale dynamique (`tools\shot.ps1 -Seq 24`, `tools\flicker.py`). Les défauts qui ne se voient que dans le mouvement (scintillement, popping, rechargements) restent invisibles sur une image figée.

## Symptômes relevés en jeu

| # | Symptôme | Groupe |
|---|----------|--------|
| S1 | Chargement initial très lent | A, B |
| S2 | Les textures autour d'un endroit mettent plusieurs dizaines de secondes à arriver | A, B |
| S3 | Les tuiles disparaissent dès qu'on tourne la tête : en revenant, on voit leur rechargement | A, B |
| S4 | Bugs de découpe (clipping) dans certaines textures | B |
| S5 | Les routes générées s'entremêlent avec les routes des tuiles | B, C |
| S6 | Les arbres générés traversent les arbres déjà présents dans les tuiles Google | C |
| S7 | Le jour, l'éclairage brûle l'image en blanc | D |
| S8 | (déjà connu) Fenêtres qui scintillent d'une image à l'autre | corrigé : 0,418 % → 0,039 % de pixels instables |

---

## A. Cesium jette les tuiles hors du champ de vision (S1, S2, S3)

Cause vérifiée : on utilise les réglages Cesium par défaut, qui sont faits pour un globe et non pour une ville dense vue depuis la rue.

- `EnableFrustumCulling = true` et `EnforceCulledScreenSpaceError = false` : une tuile hors du champ n'est plus du tout demandée. On tourne la tête, elle sort de la sélection ; on revient, elle repart de la tuile parente grossière (S3).
- `MaximumCachedBytes = 256 Mo` : bien trop peu pour les tuiles photogrammétriques d'un centre-ville. Ce qui sort du champ est évincé de la RAM, puis retéléchargé ou relu depuis le cache disque (S2, S3).
- `MaximumSimultaneousTileLoads = 20` et `LoadingDescendantLimit = 20` : on charge peu à la fois, donc le remplissage d'un lieu est lent (S1, S2).
- `CreatePhysicsMeshes = true` sur **toutes** les tuiles : chaque tuile fait cuire sa collision Chaos, en double face. Ça coûte en temps de chargement et en mémoire. On n'en a besoin que pour les traçages de la couche rue, à moins de 500 m.

Piste :
- garder les tuiles hors champ à basse précision (`EnforceCulledScreenSpaceError` avec `CulledScreenSpaceError` à 64 environ) ;
- monter le cache à 1,5–2 Go en RAM ;
- monter le parallélisme des chargements ;
- mesurer la VRAM : la RTX 2070 SUPER n'a que 8 Go, et des avertissements « over budget » sont déjà apparus.

## B. La découpe des tuiles est une superposition raster recalculée en bloc (S1–S5)

Cause vérifiée dans `SingaporeStreetLayer.cpp`, fonction `RefreshClipping` : chaque nouvelle cellule de rue (250 m) appelle `ClipOverlay->Refresh()`, au plus toutes les 3 s.

- Ce `Refresh` porte sur une seule superposition qui contient **tous** les polygones de toutes les cellules chargées : milliers de tronçons de route, octogones d'arbres, plans d'eau. Cesium jette alors les textures de découpe de **toutes** les tuiles visibles et les re-rastérise. Une tuile dont la superposition n'est pas prête est remplacée par son parent ou masquée. Résultat : des tuiles qui clignotent et se rechargent pendant le vol (S3), et un temps de chargement allongé (S1, S2).
- La découpe est une **texture** plaquée sur chaque tuile, pas une découpe géométrique. Sa précision dépend du niveau de détail de la tuile : bords en escalier, trous décalés ou trop larges sur les tuiles grossières (S4). Réglages actuels : `MaximumScreenSpaceError = 2`, texture de 2048 px.
- Pendant la seconde qui suit la construction d'une cellule, notre chaussée est posée mais les tuiles ne sont pas encore découpées. Les deux surfaces se recouvrent et scintillent (S5).
- Depuis le correctif du scintillement, la découpe ne couvre que la chaussée (`max(w - 0,4, 2,5)` m). Trottoirs, bordures et routes de service générés restent posés sur le sol des tuiles, sans découpe : ils s'entremêlent avec lui (S5).

Piste :
- une superposition par cellule, ou une découpe en tuiles fixes ;
- ne rafraîchir que ce qui change, et jamais pendant que la caméra tourne ;
- découper avant d'afficher la cellule : cacher la chaussée tant que la découpe n'est pas appliquée ;
- revoir la largeur découpée, trottoirs compris, sauf sous les façades.

## C. Deux représentations du même objet (S5, S6)

Cause de fond : les tuiles Google contiennent déjà les routes et les arbres, cuits dans la photogrammétrie. On rajoute nos routes et nos arbres par-dessus, et la découpe en colonne 2D ne sait retirer proprement ni un houppier ni un bout de chaussée.

- **Arbres.**
  - Les positions et rayons de Trees.sg ne correspondent pas exactement aux blobs photogrammétriques.
  - La découpe ne couvre que 0,85 fois la couronne, ou rien du tout si l'arbre est sous un toit.
  - Les arbres des tuiles absents de Trees.sg restent en place.
  - La découpe des routes tranche verticalement les houppiers qui débordent sur la chaussée.
  - Résultat : arbres doublés, arbres coupés en deux, et nos arbres qui traversent ceux des tuiles (S6).
- **Routes.**
  - Notre chaussée est posée à 0,15 m au-dessus du sol tracé.
  - Le relief photogrammétrique bruité dépasse souvent ±0,3 m : là où la découpe manque (voir B), le sol des tuiles perce notre route (S5).
- **Arbitrage à faire pour la passe d'optimisation.** Soit on remplace franchement : découpe large et propre des emprises de rue, nos arbres partout où la découpe passe. Soit on n'ajoute que ce que les tuiles n'ont pas (marquages en décalcomanie, lampadaires, trafic) et on renonce aux arbres générés hors des rues découpées. À trancher avec une comparaison de captures, en rafale.

## D. Exposition plafonnée trop bas le jour (S7)

Cause vérifiée dans `setup_level.py` : `auto_exposure_max_brightness = 14` (EV100).

- Une rue de Singapour en plein soleil est à EV100 15 ou 16.
- Avec le plafond à 14, l'exposition ne peut pas descendre assez : l'image est surexposée d'un à deux diaphs.
- Le défaut est aggravé par un double éclairage. Les textures Google sont des photos, ombres et soleil déjà inclus, et on les rééclaire avec un soleil à 111 000 lux et Lumen : les murs blancs saturent.

Piste :
- plafond à 16–17 EV ;
- compensation d'exposition d'environ −0,5 ;
- vérifier l'histogramme sur une rafale de jour, sans que l'exposition retarde la nuit (plancher à 1,5 à garder).

## E. Petites anomalies connues

- Eau noire la nuit : le post-process ne voit pas les reflets des fenêtres. Un léger reflet orangé a été ajouté ; à valider en jeu.
- Pastilles de sol des arbres trop plates et trop vertes ; troncs parfois énormes (échelle horizontale désormais bornée à 0,6–1,3 fois l'échelle verticale).
- En build jeu, ensure `UVChannelData.bInitialized` sur les maillages générés à l'exécution : corrigé dans le code, sera pris par le prochain paquet.

---

- Prototype des rez-de-chaussée de Chinatown (jalon 4b), actif par défaut et désactivable avec `-NoShopfronts`. Deux défauts vus sur Pagoda Street :
  1. Certaines travées flottent à hauteur des toits. Cause : là où la tuile n'a pas de collision au sol, le rayon tiré d'en dessous touche d'abord la verrière ou le toit. Correctif : on garde le sol le plus bas de 9 sondes devant la façade.
  2. ~~Vitrines non éclairées la nuit~~ : faux diagnostic, le point de vue était sur un toit. Au niveau de la rue (South Bridge Road), elles s'allument, mais trop blanches : intensité réduite de 5 à 2.

## Avancement de la passe d'optimisation (14/12/2026)

Mesures dans l'éditeur, scène de Boat Quay à 14 h. `shot.ps1 -Turn 180` fait un demi-tour : 1 s pour tourner, 1 s tête tournée, 1 s pour revenir. `tools/turncheck.py` compare ensuite l'image d'avant et celle d'après.

| Étape | Scène prête | Pixels changés au retour du demi-tour | Découpes recalculées à l'arrêt |
|-------|-------------|-------------------------------------|--------------------------------|
| Avant (réglages Cesium par défaut) | 105 s (cache disque froid), ~50 s ensuite | 17,5 % (tuiles floues au retour) | toutes les 3 s |
| A : cache 2 Go, tuiles hors champ gardées en pleine précision | 49 s | 0,7 % | toutes les 3 s |
| B : fenêtre de découpe, plans d'eau groupés, cellules montrées une fois découpées | **21 s** | **0,1 %** | **1 seule** |

- **A, fait.**
  - Réglages dans `SingaporeGoogleTiles.cpp` ; ils peuvent être changés en ligne de commande (`-TileCacheMB=`, `-TileLoads=`, `-CulledSSE=`).
  - VRAM au pic : 5,8 Go sur 8, identique avec les réglages par défaut. Garder les tuiles hors champ n'a pas fait monter ce pic.
- **B, fait.**
  - Cause principale trouvée en mesurant : chaque plan d'eau construit, un par seconde jusqu'à 4 km, relançait la découpe de toutes les tuiles. Même à l'arrêt, la ville se rechargeait en continu.
  - Désormais : une fenêtre de 650 m recentrée tous les 300 m, une seule découpe par fenêtre complète, et des cellules montrées seulement une fois découpées.
  - Les dalles de trottoir générées sont supprimées : elles s'entremêlaient avec les trottoirs des tuiles.
  - Reste : la précision raster de la découpe sur les tuiles grossières (S4) et le recalcul global à chaque recentrage.
- **D, fait en partie.**
  - Plafond d'exposition à 16,5 EV, compensation −0,3, plage Lumen élargie (`CachedLightingPreExposure=8`). Le jour ne brûle plus.
  - Reste : le ciel paraît un peu sombre face aux façades photographiées, trop claires parce qu'éclairées deux fois. Piste : assombrir l'albédo des tuiles plutôt que l'exposition.
- **C, à trancher.** Doublons arbres et routes : voir plus haut.
- **Autres constats.**
  - Une image prend environ 20 ms en jeu (la rafale de captures en coûte 120, à cause de la relecture des captures).
  - ~~Pic à 400 ms à chaque demi-tour~~ : artefact de mesure, c'était la relecture de la capture qui précède le tour. Hors de ces images, la pire image d'un demi-tour prend 53 ms (moyenne 21 ms).
  - Téléportations 1 à 9 validées : toutes chargent en 20 à 46 s (`docs/captures/teleports-1815.png`). Le point de vue Gardens a été déplacé : il était collé aux tours de Marina Bay Sands.
    - 3 Merlion : vue en rasant, l'eau de la baie ressemble à une pelouse verte unie. À revoir dans le matériau d'eau.
    - 9 Bukit Timah : nos arbres flottent sur la canopée de la forêt Google (groupe C).

## Passe d'optimisation proposée

Ordre choisi : du plus grand gain au plus petit, chaque étape mesurée sur la version packagée.

1. **Instrumentation d'abord.** Pour chaque rafale, on mesure :
   - les temps d'image CPU et GPU, en rafale ;
   - la VRAM ;
   - le nombre de tuiles chargées et la progression Cesium ;
   - un parcours scripté qui tourne sur place pendant 10 s. Il compte les tuiles qui disparaissent : le défaut S3 se mesure, au lieu de se voir à l'œil.
2. **Réglages Cesium du groupe A.** Cache, tuiles hors champ gardées, collisions seulement près de la caméra.
3. **Refonte de la découpe du groupe B.** Superpositions locales, pas de rafraîchissement global, chaussée affichée seulement une fois découpée.
4. **Exposition du groupe D.** Gain immédiat et sans risque.
5. **Arbitrage du groupe C.** Comparaison de captures avant/après, puis décision.

## Géométrie « blob » des bâtiments (S9, retour de jeu du 14/12/2026)

**Symptôme.** Les maisons et shophouses des tuiles ont des formes bruitées, en « blob ». Le sol, les arbres et les murs se fondent les uns dans les autres.

**Cause racine.** Les tuiles sont un maillage photogrammétrique unique, sans séparation sol / bâtiment / végétation. Le SPEC §2 interdit de les analyser, de les segmenter ou de les régulariser (cela reviendrait à dériver un modèle des tuiles). La seule voie permise est de **remplacer** : découper la tuile sur une zone issue de l'open data, puis construire à la place depuis l'open data seul.

**Prototype de remplacement (Chinatown, `SingaporeBuildings.cpp`).**

- **Emprises.** Bâtiments OSM de 3 à 24 m de haut (`buildings-chinatown.json`), dans un rayon de 450 m autour de la caméra. Les tours gardent la photo Google, plus fidèle qu'un volume générique.
- **Découpe.** La tuile est découpée sur l'emprise élargie de 0,8 m. La découpe part avec celle des cellules : un seul Refresh. Le volume généré n'apparaît qu'une fois les tuiles découpées (pas de double image).
- **Volume.**
  - Murs sur l'emprise exacte, enterrés de 0,6 m.
  - Sol pris par traçage 1,5 m devant chaque sommet, au plus bas.
  - Couleur d'enduit pastel tirée de l'identifiant du bâtiment.
- **Toit.**
  - Deux pans quand l'emprise est presque rectangulaire.
  - Shophouse seule (étroite et profonde) : faîtage parallèle à la rue. Rangée entière : faîtage dans la longueur, découpé en travées de 5 m avec teinte propre et mur coupe-feu.
  - Toit plat sinon.
- **Façade (`M_SG_Facade`).**
  - Fenêtres procédurales en mètres, par étage, et pas de fenêtre au rez-de-chaussée (les devantures y sont).
  - Allumées au hasard la nuit.
  - Motif filtré par `fwidth` : au loin, valeur moyenne, donc pas de scintillement.
- **Bascule.**
  - Touche C (découpe) : les bâtiments générés disparaissent avec la découpe, la ville Google d'origine revient.
  - `-NoRebuild` désactive le prototype.

**Mesures.** 297 bâtiments, 22 000 sommets, construits en 88 ms ; 948 polygones de découpe en un seul Refresh.

**Reste à faire.**
- Façades « blob » des arcades : le five-foot way de la tuile dépasse parfois l'emprise OSM de plus de 0,8 m.
- Les arbres Google restent dans les cours.
- Étendre la zone au-delà de Chinatown : il faut les emprises OSM des autres quartiers.
- Comparer avec HDB 3D / URA pour les hauteurs par niveau.

## Menu pause sans curseur (S10)

**Cause.** Échap ouvrait le menu, mais le contrôleur restait en mode « jeu seul », curseur caché.

**Correction.**
- `ASingaporeHUD::SetMenuOpen` passe en mode jeu + interface, avec curseur visible, centré et bloqué dans la fenêtre.
- Survoler une ligne la sélectionne. Clic gauche : valeur suivante ou validation. Clic droit : valeur précédente. Molette : régler.
- Les flèches et Entrée marchent toujours.

## Suite du 14/12/2026 (soir)

- **Toits.** `M_SG_RoofTiles` est un vrai motif de tuiles canal en terre cuite :
  - UV en mètres ;
  - canaux de 0,22 m, rangs de 0,32 m ;
  - teinte qui varie par tuile et par travée ;
  - motif filtré par `fwidth`, il passe à la teinte moyenne au loin.
- **Voitures éblouies la nuit.** Les phares passent de 7 000 cd à 1 500 cd, portée 30 m, rayon de source 8 cm. La voiture de devant n'est plus blanchie : l'éclairement de la carrosserie à 4 m passe d'environ 400 lx à environ 90 lx.
- **Eau du Merlion.** Revue depuis Clifford Pier à 16 h : l'eau est sombre et réfléchit Marina Bay Sands et l'ArtScience Museum, elle n'est plus en « pelouse verte ». Le défaut venait de l'eau des tuiles, visible avant que la fenêtre d'eau ne soit construite (corrigé avec le groupe B).
- **Quota Google.** Une erreur 429 sur `root.json` donne un écran noir avec 0 % de tuiles. Elle arrive après de nombreux lancements dans la journée. C'est une limite de Google, pas un défaut du jeu. Les tests automatiques doivent vérifier « tuiles 100 % » avant de juger une capture.
- **Bâtiments générés étendus au centre historique.** Couverture : Tiong Bahru, Chinatown, Tanjong Pagar, les quais, Kampong Glam et Little India (`buildings-central.json`, 9 440 emprises OSM).
  - Little India : 318 bâtiments, 1 030 polygones de découpe, une seule découpe.
  - Kampong Glam : 350 bâtiments.
  - Boat Quay : 240 bâtiments, demi-tour à 0,2 %.
- **Découpe relancée pendant un demi-tour (Kampong Glam).** Cause : un plan d'eau qui ne trouvait pas encore le sol sous les tuiles était réessayé sans fin. Posé en retard, après le demi-tour, il relançait une découpe globale, et les tuiles retombaient à 16 %.
  - Correction : 12 essais (environ 3 s), pendant lesquels la découpe attend, puis abandon jusqu'au prochain recentrage de la fenêtre. La tuile garde alors son eau d'origine.
- **`turncheck.py`.** Chaque image est ramenée à la luminosité de la référence : l'exposition qui se réadapte après le demi-tour n'est plus comptée comme une disparition. Little India passe de 63 % à 4 %.
- **Arbres flottants à Bukit Timah.** Le maillage de la forêt est drapé sur les cimes : le traçage « sol » s'arrêtait en haut de la canopée. Un arbre n'est plus posé quand son point de traçage dépasse de plus de 3,5 m le sol le plus bas sondé à 12 m autour (canopée ou toit). On ne fait que tracer des hauteurs, comme pour les routes, sans analyser les tuiles.
- **« TEXTURE STREAMING POOL OVER BUDGET ».** Message rouge à l'écran au-dessus de Boat Quay : le pool était à 1 000 Mo (défaut) et dépassait d'environ 11 Mo. `r.Streaming.PoolSize=1400` ; le message a disparu de la même vue.

## Trajectoire scriptée et chargement du Business District (S11)

**Outil.** `tools/shot.ps1 -Path "lon,lat,h;…" -PathSpeed 15 -PathDelay 60` : après 60 s de chargement, la caméra suit la polyligne à vitesse constante, en balayant ±40° en cap et −18° à +6° en tangage.
- Chaque seconde, le journal donne :
  - le temps d'image moyen et le pire ;
  - le temps GPU, du fil de jeu et du fil de rendu ;
  - les à-coups (images de plus de 50 ms) ;
  - la progression minimale des tuiles.
- Une capture `<nom>_tNN.png` toutes les 2 s. Les 3 images qui suivent chaque capture sont exclues des mesures.
- La caméra reste à 6 m au-dessus du point le plus haut tracé ici et 30 m devant. Elle monte à 12 m/s et redescend à 4 m/s. Sans cela, le premier trajet traversait les bâtiments et chargeait leurs tuiles intérieures.
- `tools/pathstats.py <log>` résume le trajet.

**« Les tours chargent mal et ça lag » : causes mesurées.** Trajet du fleuve vers Raffles Place, à 120 m, puis Tanjong Pagar.
1. **Découpe globale à chaque recentrage de fenêtre** (tous les 300 m environ). `UCesiumPolygonRasterOverlay::Refresh()` retire puis rajoute le raster sur tout le jeu de tuiles. Toutes les tuiles redeviennent non affichables, la scène retombe sur des ancêtres grossiers et se recharge : la progression passe de 70 % à 16-18 %. Dans le CBD, chaque tour compte des dizaines de tuiles fines, c'est la perte de qualité visible.
2. **Reconstruction synchrone** des devantures et des bâtiments générés : 450 ms d'un bloc au recentrage, donc un à-coup.
3. **Débit de chargement.** À 15 m/s au milieu des tours, 40 chargements parallèles ne suivent pas toujours, quels que soient les réglages de précision essayés :

| Réglage (CBD, 137 s) | Image | Tuiles min moyenne | Secondes sous 50 % |
|---|---|---|---|
| SSE 16, hors champ 16 (actuel) | 14,3 ms | 49 % | 63 |
| SSE 16, hors champ 32 | 14,0 ms | 46 % | 74 |
| SSE 20, hors champ 32 | 13,5 ms | 52 % | 53 |

Les écarts restent dans le bruit d'une passe à l'autre : la précision des tuiles n'est pas le levier.

**Corrections.**
- **Reconstruction étalée.** 3 ms au plus par image, par lots de 16 bâtiments. L'ancien jeu reste affiché jusqu'à l'échange, puis une seule découpe. Mesuré : 359-411 ms étalées. Pire image au recentrage : 128 ms (450 ms et plus avant).
- **Raster de découpe deux fois plus fin** (`MaximumScreenSpaceError` 2 → 1, `-ClipSSE=` pour comparer). La découpe déborde moins sur les tuiles grossières affichées pendant le chargement.
- **Sous-couche de sol.** Dalle de pavés 0,4 m sous le sol des tuiles, sur chaque cellule. Hauteurs tracées depuis le dessous, minimum 3×3. Elle bouche les trous de découpe en bleu, où l'on voyait le vide sous la ville quand les tuiles étaient grossières. `-NoUnderlay` la désactive.
- **Flou de mouvement réduit** (0,5 → 0,2, maximum 1,5 %). En vol au niveau de la rue, il étalait façades et enseignes.
- **Arbres Google remplacés par les nôtres.** La découpe de chaque arbre NParks couvre toute sa couronne (×1,1, au moins 2,5 m) au lieu de 85 %, et la pelouse sous l'arbre couvre la découpe.
- **Avertissement rouge « RAY TRACING GEOMETRY ALWAYS RESIDENT ».** Nos maillages générés (83 Mo sur un pool de 400 Mo) sont toujours résidents par nature. Seuil de l'avertissement porté à 60 %.
- `-TileSSE=` et `-CulledSSE=` permettent de comparer d'autres précisions.

**Résultat.** Même trajet, toutes corrections, trois passes :
- tuiles min moyenne 53 à 65 % (46 à 52 % avant) ;
- 22 à 52 s sous 50 % (53 à 74 avant) ;
- image 13,9 ms (jeu 13,1, rendu 10,7, GPU 11,0) ;
- pire image au recentrage 107-128 ms.

Les tours de Raffles Place sont nettes à 90 m. La sous-couche ne coûte rien : 14,2 ms sans, 13,9 ms avec.

Le fil de jeu est le goulot quand les tuiles arrivent en masse : 20-23 ms, création des maillages et des collisions Cesium. Il reste un à-coup isolé (110-180 ms) par passe, hors recentrage, d'origine non identifiée : ramasse-miettes ou lot de tuiles.

**Pistes du joueur.**
- **Brouillard.** Cesium choisit les tuiles par erreur à l'écran (SSE). Un brouillard Unreal seul cache le lointain mais ne réduit pas ce qui est chargé. La « fog culling » de Cesium ne coupe qu'au-delà de centaines de kilomètres avec la table de densité par défaut. Pour un vrai gain, il faudrait modifier le plugin (table `fogDensityTable` plus dense, environ 6 km au sol), avec un brouillard Unreal assorti pour masquer la coupure. Le gain serait faible ici : les tuiles lointaines sont déjà grossières et peu coûteuses, la charge est dans les 300 premiers mètres.
- **Nanite.** Il exige des maillages construits hors ligne en clusters. Les tuiles Google arrivent en flux, au moment de l'exécution : Nanite ne peut pas les traiter, et SPEC §2 interdit d'en dériver des maillages à stocker. Le format 3D Tiles est déjà le mécanisme équivalent : une hiérarchie de niveaux de détail choisie par erreur géométrique à l'écran, la même idée que les clusters Nanite, mais par tuile plutôt que par cluster. Nanite reste possible pour nos propres maillages (bâtiments générés, arbres), mais ils sont légers ; le gain serait négligeable.

**Défauts vus sur les captures, non corrigés.**
- Morceaux d'arbres Google sans entrée NParks, coupés à moitié par une découpe de place ou de rue (Chinatown). Ils flottent au-dessus de nos pavés.
- Travées de devantures posées sur des bâtiments du front d'eau (Fullerton) : boîtes colorées sans boutique derrière.
- Auvents et verrières Google (passages couverts) absents des emprises OSM : ils restent au-dessus de nos toits générés.
- Grands arbres Google hors NParks (terrains privés) : pas remplacés, faute de données ouvertes de position.
- Teintes vertes de la palette des bâtiments générés : très saturées en plein soleil après la courbe de tons. **Corrigé** : palette désaturée.
- Devantures sur le front d'eau près du Fullerton : c'est One Fullerton (commercial, 2 niveaux), qui a réellement des restaurants côté quai. Pas un défaut.
- **À-coup isolé (95-142 ms) : ce n'est pas le ramasse-miettes.**
  - Le trajet journalise chaque passe du ramasse-miettes (28 à 109 ms) et chaque image de plus de 80 ms, avec le temps du fil de jeu.
  - Les à-coups tombent à d'autres moments que le ramasse-miettes : au recentrage de la fenêtre (95 ms : découpe) et à un virage du trajet (142 ms, dont 133 ms sur le fil de jeu, GPU à 12 ms).
  - Au virage, beaucoup de tuiles entrent dans le champ d'un coup. Cesium limite déjà leur finalisation à 5 ms par image (`mainThreadLoadingTimeLimit`), mais c'est une limite souple : un lot de tuiles avec leurs collisions la dépasse.
  - Les collisions des tuiles sont nécessaires (sol tracé pour les routes, arbres, bâtiments) et ne peuvent pas être coupées.
  - Suite possible : profiler avec Unreal Insights (`-trace=cpu`) pour isoler la part de création des corps physiques.

**Version jouable** (paquet du commit 6804ee2), trajet Chinatown → China Square sur l'exe :
- 346 puis 421 bâtiments, 248 et 180 ms étalées ;
- tuiles min moyenne 69 %, 4 s sous 50 % ;
- image 19 ms (jeu 18,7, GPU 12,0), pire 108 ms.

### Suite (15/12/2026) : à-coup Cesium, brume, trous noirs

**À-coup au virage : 81 ms dans Cesium.** Profil Unreal Insights du trajet CBD (`-trace=cpu,frame`, puis export `TimingInsights.ExportTimingEvents` sans interface). L'image de 124 ms au virage se répartit ainsi :
- `Cesium::RemoveCollisionForTiles` : 81 ms ;
- `ShowTilesToRender` : 35 ms.

Les tuiles qui quittent la sélection perdent toutes leur collision dans la même image, et `SetCollisionEnabled(NoCollision)` détruit leurs corps Chaos.
- **Correctif local** `tools/patch-cesium.py` (idempotent, appliqué par `fetch-cesium.ps1`) : ces tuiles passent en file, 2 ms au plus par image. Une tuile réaffichée entre-temps garde sa collision.
- **Mesuré** : pire image au virage 76-82 ms, contre 95-142 ms avant.
- **Reste** : 35 ms d'activation des collisions des tuiles entrantes. On ne peut pas les différer, car nos traçages de sol en dépendent.

**Chargements parallèles.** 20 au lieu de 40 : 57 % de tuiles en moyenne, contre 45-65 % à 40. C'est dans le bruit, on garde 40.

**Ramasse-miettes.** Passes de 28 à 109 ms, jamais au moment des à-coups.

**Brume.** Nouvelle ligne « Brume » dans le menu Échap (`-Haze=0|1|2`) : normale, légère ou marquée.
- Légère et marquée : rien dans les 400 premiers mètres, puis densité ×2,5 ou ×5.
- Légère donne une brume tropicale crédible et cache le lointain grossier.
- C'est un effet purement visuel : la sélection des tuiles par Cesium ne change pas. La coupure par brouillard de Cesium ne servirait à rien ici : les tuiles qu'elle écarte gardent la précision hors champ (`CulledSSE`), la même qu'à l'écran.

**Trou noir octogonal sur le toit des Shoppes (Marina Bay Sands).** Ce n'était pas un arbre mais le **Rain Oculus**, vasque-fontaine dans le toit, cartographiée comme plan d'eau dans OSM. Notre plan d'eau plat, posé à 39 m, remplaçait la vasque de verre par un disque noir.
- Correction : un petit plan d'eau (rayon < 150 m) est perché s'il dépasse de plus de 8 m le sol le plus bas à 15 m autour **et** s'il est au-dessus de 30 m. On garde alors l'eau des tuiles, sans découpe.
- Le seuil absolu est nécessaire : les sondes tombent parfois dans la baie.
- Concerne le Rain Oculus et deux piscines sur des toits (52 et 54 m).
- Au passage, un arbre NParks situé dans une emprise OSM (sous un toit) n'est plus remplacé : sa découpe trouerait le toit. Le seuil « ciel ouvert » passe à 1,3 × hauteur + 4 m, sur 9 sondes.

---

# Version web (22/12/2026)

### Façades superposées : le vrai scintillement en mouvement
- **Vu** : une tour de Raffles Place dont les fenêtres clignotent en avançant, invisible caméra fixe.
- **Cause** : OpenStreetMap décrit souvent un bâtiment deux fois (enveloppe et « parties 3D », chantier et bâtiment fini). 1 850 paires de volumes avaient des murs au même endroit, soit 6 millions de m² de façade.
- **Correction** dans `build-world.mjs` : un volume contenu dans un autre est retiré (983), une tour posée sur un socle commence au toit du socle (1 457), un mur confondu avec celui d'un voisin plus haut est masqué.
- **Mesuré** (`flicker.mjs`, zone de la tour) : oscillation de 6,6 à 0,6 sur 255. Il reste 212 paires, surtout des auvents sans façade.

### Tours fantômes au loin
- **Vu** : des colonnes de plusieurs kilomètres au-dessus d'Orchard.
- **Cause** : des galeries souterraines ont un nombre d'étages négatif ; le fichier lointain ne stocke que des entiers positifs.
- **Correction** : volumes souterrains ignorés, hauteurs bornées.

### Dalles flottantes à South Beach
- **Cause** : les tours héritaient du type « auvent » de l'enveloppe voisine. Le parent retenu est maintenant le plus petit volume qui contient la partie.

### À-coups en roulant
- **Causes** : une matière compilée par enseigne (jusqu'à 670 ms) et des tampons entiers renvoyés à chaque image (2,4 Mo).
- **Correction** : une seule matière d'enseigne, tous les shaders préparés derrière l'écran de chargement, envois partiels (21 Ko).
- **Deuxième passe** : un shader échappait à la préparation (la ville lointaine, qui ne reçoit pas d'ombres, est une variante à part) et bloquait la carte 380 ms au départ. L'ancien contrôle ne voyait que le temps JavaScript ; `uploads.mjs` liste maintenant tous les shaders créés après le départ.
- **Enseignes** : 88 copies d'images dans une seule image, avec attente entre deux files de la carte. Elles partent en pixels bruts, une planche par image.
- **Mesuré à Orchard** : pire image de 244 à 19 ms.

### Le vélo n'avançait plus (livré par erreur dans la version de 11:51, commit 43846b7)
- **Vu** : la vitesse monte, le vélo reste sur place.
- **Cause** : un commentaire `//` inséré au milieu d'une ligne de `player.js` désactivait toute la fin de la ligne, déplacement compris.
- **Pourquoi les contrôles ne l'ont pas vu** : le pilote automatique de `ride.mjs` replaçait le vélo quand il prenait du retard, et la distance affichée était la vitesse cumulée. Les mesures d'À-coups faites avec cette version portaient donc sur un déplacement par bonds.
- **Correction** : commentaire fermé, trajets mesurés de nouveau.
- **Contrôles ajoutés** : `features.mjs` appuie sur de vraies touches et mesure les mètres parcourus et le virage ; `ride.mjs` compte la distance réelle et échoue si elle est trop courte ; `depart.mjs` rejoue l'accueil, le départ et la téléportation dans la version livrée, avant chaque livraison.

### Bâtiments peu ressemblants
- **Hauteurs contradictoires** : 266 bâtiments d'OSM ont une hauteur incompatible avec leur nombre d'étages (24 m pour 2 niveaux à CHIJMES, 15 m pour 2 niveaux à Clarke Quay). Les petits édifices ordinaires suivent maintenant leurs étages ; ces deux ensembles ont leurs vraies proportions.
- **Volumes dessinés par-dessus un modèle** : des parties OSM voisines recouvraient les tours remodelées. Chaque modèle peut déclarer une zone à dégager.
- **Toit de Tangs suspendu** : la tour qui le porte manque dans les données ; elle est construite avec lui.
- **Toits à jour sur les plans en L, T ou croix** : les versants étaient calculés pour un rectangle. Ils montent maintenant depuis chaque mur.
- **Climatiseurs devant les fenêtres** : posés entre les baies.

### Halls de bureaux trop lumineux la nuit
- **Vu** : la mesure d'oscillation en roulant au bord du fleuve passait de 13 à 18 % de pixels ; la carte des écarts montrait l'eau, pas les façades.
- **Cause** : grands halls vitrés trop intenses, reflétés par les vagues.
- **Correction** : éclairage divisé par trois et dégradé vers le haut : 15 %, le reste vient du mouvement normal des reflets.

### Chargement lent en développement seulement
- **Vu** : 9 à 15 s d'attente dans les captures près d'Orchard et de Bugis.
- **Cause** : le serveur de développement Vite servait lentement les 22 000 fichiers du monde. La version livrée n'était pas touchée.
- **Correction** : service direct des fichiers : 60 cellules en 0,13 s au lieu de 11,5 s.
- **Au passage** : un second commentaire `//` en milieu de ligne, dans `world.js`, désactivait une mesure de temps.

### Images lentes en tournant la tête
- **Vu** : cinq images de suite entre 30 et 64 ms, toujours au même endroit d'un trajet dans Chinatown.
- **Cause** : three.js n'envoie un maillage à la carte graphique que la première fois qu'il entre dans le champ. Dans un virage, tous ceux chargés derrière le joueur partaient d'un coup.
- **Correction** : `web/src/upload.js` envoie les tampons par tranches de 128 Ko dès leur arrivée, puis met la maille en scène. Plus longue image sur ce trajet : 19 ms.
- **Mesure** : `ride.mjs … "&noshot&prof&lent"` ne profile que les images lentes.

### Routes soulevées par les passerelles piétonnes
- **Vu** : à Nutmeg Road, une passerelle traversait la chaussée à hauteur du cycliste et la rue faisait des bosses entre des murets.
- **Cause** : la montée d'un pont se propageait à toutes les voies reliées. Une passerelle piétonne soulevait donc la rue où elle se posait ; ses rampes allaient jusqu'à l'axe de la chaussée.
- **Correction** : dans `web/pipeline/build-world.mjs`, les hauteurs des routes ne dépendent plus que des ponts routiers. Les chemins se calent ensuite dessus, se posent sur le trottoir, et 383 pieds d’escalier trop proches sont écartés. Une rampe qui passe à moins de 1,3 m au-dessus d’une rue touche le sol.
- **Résultat sur l'île** : 930 tronçons de route remis à plat. 11 passerelles frôlent encore une chaussée, sur 5 148.

### Tablier transparent et regards vides
- **Vu** : le tablier des cuisiniers traversait la chemise ; les yeux des passants étaient de simples rectangles.
- **Correction** : `web/src/head.js` (crâne sculpté, yeux en volume, chevelure, voile, casque) et tablier posé sur la forme du buste.

### Tours peintes en bleu
- **Vu** : des immeubles de bureaux en béton bleu vif à Novena.
- **Cause** : la couleur notée dans OpenStreetMap décrivait le verre, elle était appliquée aux murs.
- **Correction** : un bleu d'OSM choisit désormais une façade de verre.

### Linge noir aux fenêtres des HDB
- **Vu** : les vêtements des perches à linge étaient noirs, comme des bâtons flottants.
- **Cause** : une toile est une simple feuille. Vue de dos, sa normale fuyait l'œil et l'occlusion ambiante la croyait enfouie.
- **Correction** : dans `web/src/shaders.js`, la normale d'une surface vue de dos se retourne vers l'œil. Cela vaut aussi pour les stores et les parasols.

### Lumière des lampadaires coupée net
- **Vu** : la nuit, de grands rectangles sombres se dessinaient sur la chaussée.
- **Cause** : la portée d'un lampadaire dépassait la zone où le sol allait le chercher.
- **Correction** : neuf cases lues au lieu de quatre, et une intensité qui s'annule avant leur bord.

### Sol rouge au crépuscule
- **Cause** : l'horizon orangé éclairait la scène de tous les côtés.
- **Correction** : l'orangé reste du côté du soleil, l'horizon opposé est bleu-gris.

### À-coups au premier lancement d'une nouvelle version
- **Vu** : jusqu'à 260 ms d'arrêt pendant la première balade, à l'apparition d'une plaque de rue, d'un message ou d'une fiche.
- **Cause** : Chrome compile un programme de dessin la première fois qu'il affiche chaque élément de l'interface, sur le fil qui sert aussi la 3D. Une fois en mémoire, l'à-coup disparaît, d'où des mesures trompeuses.
- **Correction** : `ui.rehearse()` montre chaque élément dans ses différents états derrière le voile de chargement.
- **Contrôle ajouté** : `ride.mjs … "&froid"` force le pilote à tout recompiler, comme au premier lancement.

### Jeu injouable sur téléphone
- **Cause** : aucune commande tactile, et 625 Mo de textures dont quatre faisaient 520 Mo.
- **Correction** : `web/src/touch.js` (deux pouces et quelques boutons), une qualité « Téléphone » et des textures réduites, soit 229 Mo.
- **Piège** : un appui juste après un glissement ne produisait pas de clic. Les boutons réagissent au lever du doigt.
- **Contrôle ajouté** : `tactile.mjs` joue avec de vrais appuis simulés, debout et couché.
- **Reste** : mesuré seulement sur un téléphone simulé par Chrome, avec la carte graphique du PC.

### Jeu à distance : boutons en retard quand la liaison perd des paquets
- **Vu** : à 3 % de pertes, un appui sur 40 attendait 319 ms.
- **Cause** : le canal fiable de WebRTC ne renvoie un message isolé qu'après un long délai.
- **Correction** : chaque ordre est numéroté et répété jusqu'à l'accusé de réception (`tel.js`, `flux.js`). Pire cas : 110 ms.
- **Contrôle ajouté** : `flux.mjs boutons`.

### Jeu à distance : écran noir si le téléphone appelle pendant le chargement
- **Vu** : le son et les boutons marchent, aucune image n'arrive.
- **Cause** : le jeu raccordait le son à l'appel en cours, pas l'image.
- **Correction** : `Flux.attach` raccorde les deux. Ce cas est devenu le cas normal, le jeu se chargeant à l'ouverture de la page.

### Jeu à distance : le HEVC abandonné en cours de partie
- **Vu** : à 2 Mb/s, ou dès le premier appel après un lancement, la vidéo passait en H.264 jusqu'à la fin de l'appel.
- **Cause** : l'image réduite avait un côté impair (1467, 1173), que l'encodeur HEVC de la carte refuse. Chrome réduisait aussi l'image de son côté. Au premier appel, la première image filmée avait encore la taille de la fenêtre, 1264×625.
- **Correction** : réductions en huitièmes, une seule adaptation de taille, celle du jeu, et l'image est mise à sa taille avant d'être filmée.
- **Contrôle** : `flux.mjs debits,pertes` affiche la taille et le format à chaque palier.

### Jeu à distance : l'image ne rétrécissait jamais sous 16 images/s
- **Cause** : l'adaptation attendait 8 images par demi-seconde et repartait de zéro à chaque fois.
- **Correction** : elle cumule les images jusqu'à en avoir 8.

### Gel au premier décollage (non corrigé)
- **Vu** : 2,6 s d'arrêt la première fois qu'on appuie sur « Voler » avec un profil de navigateur neuf, 0,1 s ensuite.
- **Cause probable** : 31 programmes de dessin sont créés à ce moment. Le phare est attaché au vélo, que le vol masque : la liste des lumières change, donc les matières sont recompilées.
- **Piste** : garder le phare dans la scène à intensité nulle. Non fait, le rendu étant figé. Le profil du jeu à distance a été préchauffé sur ce PC.
- **Contrôle ajouté** : `flux.mjs envol`.

### Jeu à 10 images/s quand un modèle LLM est chargé
- **Cause** : le modèle occupe 7 Go des 8 Go de la carte ; les données du jeu font l'aller-retour avec la mémoire du PC.
- **Réponse** : `Telephone.cmd` et le téléphone le signalent. Le jeu ne touche pas au modèle.

### Limites connues
- **Blocage isolé, cause non trouvée** : sur 20 balades en qualité haute, trois ont eu une seule image longue (68, 115 et 245 ms). Elle ne se reproduit pas au même endroit. Le seul cas enregistré en détail (85 ms) montre le jeu et Chrome inactifs pendant que Chrome attend le signal de l'écran. L'objectif « aucun à-coup de plus de 50 ms » n'est donc pas tenu à chaque fois.
- Quelques images de 20 à 30 ms par balade.
- Marina South et The Float sont des chantiers dans OpenStreetMap : sol brun.
- Les intérieurs et les voitures sont volontairement simples ; les passants sont détaillés jusqu'à 24 m, simplifiés au-delà.
