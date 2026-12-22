# Rendu : audit, choix et coûts

Objectif : l'image la plus réaliste possible sur une RTX 2070 Super (8 Go), à 1600×900, sans descendre sous 72 images/s de moyenne en roulant.
Aucune photo n'est utilisée comme texture. Les photos libres de `docs/REFERENCES.md` ont seulement servi à régler couleurs et formes à l'œil.

## Ce qui trahissait l'image de synthèse

Audit fait à 8 h, 13 h et 17 h 30, du plus gênant au moins gênant :

1. lumière ambiante identique partout, donc aucune profondeur dans les rues étroites ;
2. vitrages qui reflétaient une silhouette de ville inventée ;
3. murs trop propres et couleurs trop claires ;
4. voitures à facettes, sans vernis ;
5. feuillage et herbe trop saturés, feuilles trop grandes ;
6. exposition fixe, ciel sans ombre de nuages ;
7. la nuit, fenêtres toutes identiques et lumière des lampadaires coupée net.

## Ce qui a été fait

| Sujet | Technique | Fichier |
|---|---|---|
| Lumière indirecte | relief de la ville (1 m) et volume de 128 × 128 × 12 sondes autour du joueur ; 32 rayons par sonde ; plusieurs rebonds par réemploi du résultat précédent | `relief.js`, `gi.js` |
| Couleur des rebonds | un mur ocre ou une pelouse teintent la rue ; les vitrines éclairent le trottoir la nuit | `gi.js` |
| Reflets | rayon tracé dans le relief : les vitres et le sol mouillé montrent les vrais immeubles voisins, leurs fenêtres allumées et les arbres | `gi.js` |
| Ciel et air | horizon chaud seulement du côté du soleil, ombres de nuages au sol, rayons de soleil dans l'air lointain | `shaders.js`, `engine.js` |
| Exposition | l'œil s'adapte à la luminance moyenne de l'image, plus vite vers le clair que vers le sombre | `engine.js` |
| Matières | bitume, gazon et béton ramenés à des clartés plausibles ; coulures sous les fenêtres et patine tropicale | `shaders.js` |
| Végétation | petites feuilles, contre-jour, reflet rasant limité pour ne pas blanchir l'herbe | `build-textures.mjs`, `trees.js` |
| Véhicules | carrosseries galbées, vernis qui reflète la rue, optiques intégrées, rétroviseurs, calandre, plaques | `actors.js` |
| Nuit | fenêtres d'intensité variée et stores à demi baissés, lampadaires fondus jusqu'à 16 m | `shaders.js` |
| Image finale | netteté après l'agrandissement temporel, grain très léger, profondeur de champ en mode photo (touche P, la mise au point suit le centre) | `engine.js` |

## Ce qui a été écarté

| Technique | Raison |
|---|---|
| Reflets et lumière indirecte en espace écran (SSR, SSGI) | ils disparaissent au bord de l'image et doublent ce que font déjà les sondes et le relief |
| Ombres de contact en espace écran | la cascade d'ombre proche a déjà une précision d'environ 2,5 cm |
| Flou de mouvement | il gêne la lecture de la route à vélo |
| Lancer de rayons matériel | WebGPU ne donne pas accès aux unités RTX de la carte |

## Sondes et ombres par qualité

| Qualité | Résolution interne | Sondes par image | Netteté, rayons de soleil | Miroir d'eau |
|---|---|---|---|---|
| Téléphone | 60 % | 2 048 | non | non |
| Basse | 55 % | 3 072 | non | non |
| Standard | 70 % | 6 144 | oui | oui |
| Haute | 85 % | 8 192 | oui | oui |
| Film | 100 % | 12 288 | oui | oui |

## Mesures

Balades automatiques de 20 à 25 s à 1600×900 en qualité haute, sur la version livrée. Temps d'image en millisecondes.

| Trajet | Moyenne avant ce travail | Moyenne | 99ᵉ centile |
|---|---|---|---|
| Nutmeg Road, 8 h 30 | 8,8 | 12,3 | 18,3 |
| Chinatown, 15 h | 8,6 | 11,5 | 17,2 |
| Orchard Road, 17 h 24 | 9,5 | 11,0 | 15,6 |
| Clarke Quay, 20 h | 10,1 | 12,1 | 18,0 |
| Quartier des affaires, 14 h | non mesuré | 13,2 | 19,4 |
| HDB de l'est, 18 h 30 | non mesuré | 10,7 | 18,3 |
| Chinatown, qualité Téléphone, sur ce PC | sans objet | 7,6 | 9,8 |

- Le rendu coûte donc 1,5 à 3,5 ms de plus par image. La moyenne reste au-dessus de 72 images/s partout.
- L'objectif de 18 ms au 99ᵉ centile n'est pas tenu à Nutmeg Road, dans les HDB de l'est et au quartier des affaires (18,3 à 19,4 ms).
- Ces mesures ont été prises avec d'autres programmes ouverts. Plus tôt le même jour, les mêmes trajets donnaient 0,8 à 2,1 ms de moins.
- Scintillement à l'arrêt, 15 h : 0,83 % de pixels instables avant, 0,18 % après. En mouvement : 9,2 % avant, 11,2 % après, à cause du grain et d'une image plus nette ; le grain a été réduit de moitié depuis.

## Limites

- Les voitures et les passants n'apparaissent pas dans les reflets des vitres : seuls les bâtiments, le sol et les arbres y sont.
- La lumière indirecte ne couvre que 250 m autour du joueur. Au-delà, elle redevient uniforme.
- Le relief n'a qu'une hauteur par point : sous un pont ou une galerie couverte, la lumière indirecte est approchée.
- Les intérieurs sont dessinés dans la vitre, sans vrai volume.
