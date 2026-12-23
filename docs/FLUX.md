# Jouer sur téléphone à distance : flux vidéo

Le PC dessine la ville (qualité haute) et l'envoie en vidéo. Le téléphone affiche la vidéo, dessine l'interface et renvoie les gestes.
Avant, le téléphone téléchargeait la ville et la dessinait lui-même, en qualité réduite. Ce mode existe toujours (`Partager.cmd`).

## Jouer

1. Sur le PC : double-cliquer sur `Builds/Web/Telephone.cmd` (fermer d'abord la fenêtre de `Partager.cmd` si elle est ouverte).
2. Sur le téléphone, Tailscale connecté : ouvrir dans Safari l'adresse affichée par la fenêtre (`http://nom-du-pc:5443/`).
3. Pour le plein écran : Partager > Sur l'écran d'accueil, puis lancer l'icône.

Fermer la fenêtre du PC arrête tout. Le jeu se charge quand le téléphone ouvre la page (environ 5 s), et libère la carte graphique après 10 minutes sans personne : la fenêtre peut rester ouverte.
Après un redémarrage du PC, relancer `Telephone.cmd` : il attend Tailscale jusqu'à une minute, et relance tout seul le jeu si celui-ci s'arrête. Il ne démarre pas avec Windows.
Réglages > « Images par seconde » affiche le débit, l'aller-retour, les pertes et la route. Réglages > « Débit maximal » limite la consommation : 12 Mb/s font 5,4 Go par heure, 5 Mb/s en font 2,3.

**Mémoire de la carte graphique** : le jeu a besoin d'environ 2 Go libres. Un modèle LLM chargé en prend 7 sur 8 et fait tomber le jeu à 8 à 19 images/s en qualité haute, avec ou sans flux. La fenêtre et le téléphone le signalent.

## Ce qui existe, et pourquoi ce choix

| Solution | Licence | Pour | Contre, ici |
|---|---|---|---|
| **WebRTC de Chrome** (retenu) | BSD (libwebrtc) | UDP ; débit adapté en continu ; paquets perdus redemandés ; NVENC par Windows en H.264 et HEVC ; rien à installer, ni sur le PC ni sur l'iPhone ; image au format exact de l'écran | réglages de NVENC choisis par Chrome |
| Sunshine + Moonlight iOS | GPL-3.0 | la référence libre ; correction d'erreurs ; très faible latence en réseau local | débit fixe dans la version officielle (l'adaptation n'existe qu'en propositions et variantes [1][2]) ; Moonlight iOS seulement en paysage, demande ouverte depuis 2020 [3] ; service Windows, appairage et application à installer ; filme l'écran du PC, interface comprise |
| Apollo, variante de Sunshine | GPL-3.0 | crée un écran virtuel à la taille du téléphone [4] | mêmes limites côté Moonlight |
| moonlight-web | GPL-3.0 | Moonlight dans le navigateur, relayé en WebRTC [5] | ajoute Sunshine et un relais pour finir en WebRTC |
| Selkies | MPL-2.0 | bureau distant dans le navigateur | serveur Linux seulement, WebSocket (TCP) par défaut [6] |
| WebCodecs + WebTransport | API du web | contrôle total | contrôle de débit et reprise des pertes à écrire ; WebTransport relevé en échec sur un iPhone sous iOS 26.6 [7] |

Points vérifiés :
- La RTX 2070 SUPER encode H.264 et HEVC, pas l'AV1 [8]. L'iPhone 15 (A16) annonce HEVC et H.264, pas l'AV1 [9]. HEVC est donc le meilleur format commun.
- Chrome encode le HEVC en WebRTC depuis la version 136 [10], Safari le reçoit au format standard depuis la version 18 [11]. Sur ce PC, Chrome 159 annonce HEVC et H.264 matériels à 1080p et 120 images/s, debout et couché.
- Un iPhone réel sous iOS 26.6 a ouvert une liaison WebRTC vers une adresse Tailscale [7]. En 4G, l'échec courant vient des adresses cachées en `.local`, que l'autre côté ne sait pas résoudre [12].

### Ce que font les services commerciaux

| Service | Ce qu'il publie | Repris ici |
|---|---|---|
| Parsec | protocole maison sur UDP, chiffré ; aucun tampon vidéo ; en cas de congestion, on change le débit de l'encodeur [13] | UDP, attente vidéo réglée à zéro, débit piloté par la liaison |
| GeForce Now | 15 Mb/s en 720p60, 25 Mb/s en 1080p60, moins de 80 ms jusqu'au serveur [14] ; client WebRTC pour Safari dès 2020 [15] | même technique sur iPhone |
| Shadow | UDP par défaut, HEVC conseillé quand le débit manque [16] | UDP et HEVC |
| Guide NVENC de NVIDIA | débit constant, tampon d'environ une image, pas d'images de référence futures pour la faible latence [17] | c'est le mode « temps réel » demandé par Chrome |

## Comment ça marche

- `web/play/flux.mjs` lance un Chrome sans fenêtre qui joue, et sert la page du téléphone. Une seule porte (5443), déjà partagée par Tailscale, accepte http et https. Tailscale chiffre tout, donc http suffit et évite l'avertissement de certificat.
- L'appel tient en un aller-retour : le téléphone envoie son offre, le PC répond. Les adresses cachées sont remplacées par celles de Tailscale : la vidéo ne peut passer que par ce réseau privé, sans serveur tiers.
- `web/src/flux.js` (PC) filme le canvas du jeu et applique les gestes. `web/src/tel.js` (téléphone) réutilise le plan, les menus et les manches du jeu.
- **L'interface n'est pas filmée** : elle reste nette à tout débit, et les manches réagissent sans attendre le réseau.
- **Les gestes** partent à chaque image par un canal sans renvoi. Chaque message contient l'état complet des pouces et le cumul du regard : le suivant rattrape un message perdu. Les ordres (boutons, menus) sont numérotés et répétés jusqu'à l'accusé de réception.
- **Le débit** est celui que WebRTC estime. Si l'encodeur n'arrive plus à tenir la finesse (QP au-dessus de 37), l'image envoyée rétrécit par paliers, puis regrandit. Les paliers sont des huitièmes, pour garder des côtés pairs : sur un côté impair, l'encodeur HEVC de la carte renonce et Chrome passe en H.264 jusqu'à la fin de l'appel. L'adaptation de taille propre à Chrome est coupée pour la même raison.
- **Son et image** sont deux flux séparés : l'image n'attend pas le son.
- Seule différence de rendu : le grain de film est coupé pendant le flux, car il change à chaque image et coûterait du débit. Le jeu sur PC n'est pas touché.
- Une mesure par seconde est écrite dans `Builds/Web/flux.log`, sur le PC seulement.

## Mesures (23/12/2026)

### Liaison réelle PC – iPhone 15, par Tailscale

| Moment | Route | Aller-retour |
|---|---|---|
| 14:21 | directe (UDP), après un premier paquet par le relais de Paris | 56 ms |
| 14:23, 40 paquets, téléphone inactif | directe, IPv6 | 35 à 198 ms, 93 en moyenne, 0 perte |
| 14:40 | relais d'Amsterdam | 108 à 177 ms |
| 14:49 | relais, puis directe après 3 essais | 62 à 123 ms, puis 32 ms |

La liaison passe donc parfois par un relais, en TCP et plus lent, puis redevient directe. Le jeu l'affiche. Le débit réel n'est pas encore mesuré : il demande un vrai flux vers l'iPhone.
Le PC est en Wi-Fi (175 Mb/s annoncés) : un câble réduirait la gigue.

### Téléphone simulé (Chrome aux dimensions d'un iPhone 15) et liaison mobile simulée

Le banc `web/tools/flux.mjs` fait passer la vidéo par un relais UDP qui impose débit, délai, gigue et pertes.

| Essai | Résultat |
|---|---|
| Gestes à deux pouces, boutons, réglages, plan, photo, rotation, son ; 50 ms et 1 % de pertes | tout passe, debout et couché |
| Effet d'un bouton, 60 ms et 3 % de pertes, 80 appuis | aucun perdu ; « Vue » : médiane 33 ms, pire 110 ms (319 ms avant la répétition des ordres) ; « Monter » : médiane 73 à 80 ms, pire 182 ms |
| Coupure de 2,5 s | repart seul |
| Coupure de 14 s | nouvel appel, la balade reprend |
| Vrai port 5443, par l'adresse Tailscale du PC | page, appel, départ et pouce passent, en HEVC dès le premier appel (2 lancements à neuf sur 2) |
| Lanceur tué net, puis relancé avec le même profil | repart en 2 à 4 s, aucun processus oublié |

En roulant et en tournant (pilote automatique), 50 ms d'aller-retour, 10 ms de gigue, qualité basse, pendant qu'un modèle LLM occupait la carte. Fenêtres de 9 s. Le jeu lui-même ne dépassait pas 13 à 24 images/s : **les images par seconde sont donc celles du jeu sur une carte pleine, pas la limite du flux**.

| Liaison | Débit utilisé | Images/s | Aller-retour | Pire écart entre deux images | Image envoyée | QP |
|---|---|---|---|---|---|---|
| 20 Mb/s | 3,7 Mb/s | 15 | 58 ms | 297 ms | 816×1760 HEVC | 25 |
| 8 Mb/s | 4,5 Mb/s | 15 | 65 ms | 240 ms | 816×1760 HEVC | 25 |
| 4 Mb/s | 3,0 Mb/s | 14 | 82 ms | 235 ms | 816×1760 HEVC | 27 |
| 2 Mb/s | 1,2 Mb/s | 13 | 60 ms | 193 ms | 816×1760 HEVC | 35 |
| 15 Mb/s, 1 % de pertes | 4,0 Mb/s | 24 | 62 ms | 156 ms | 816×1760 HEVC | 28 |
| 15 Mb/s, 3 % de pertes | 4,4 Mb/s | 23 | 68 ms | 270 ms | 816×1760 HEVC | 27 |
| 15 Mb/s, 8 % de pertes | 1,9 Mb/s | 22 | 61 ms | 280 ms | 816×1760 HEVC | 27 |
| 15 Mb/s, 15 % de pertes | 0,4 Mb/s | 14 | 59 ms | 462 ms | 510×1100 HEVC | 39 |

- **Débit** : jouable à 2 Mb/s, avec une image plus douce. À 60 images/s le même débit serait partagé entre plus d'images : à remesurer.
- **Pertes** : jusqu'à 8 %, l'image reste nette, avec 3 brefs arrêts en 9 s. À 15 %, elle devient floue et saccadée.
- **Chute de 20 à 3 Mb/s** : environ 4 s de gêne, pire arrêt 0,7 s, puis le jeu se recale. L'image regagne sa taille en une dizaine de secondes.

**Pas encore mesuré** : fluidité, latence du geste à l'image et débits limités en qualité haute, carte libre. Avec un modèle LLM en mémoire, le jeu seul tourne à 10 images/s en qualité haute : les chiffres ne vaudraient rien.
**Pas encore essayé** : un vrai iPhone.

**Le jeu sur PC** n'est pas modifié hors du mode flux. `features.mjs` donne les mêmes résultats sur la version figée et sur celle-ci, y compris les mêmes seuils de fluidité manqués, dus à la carte pleine. À refaire carte libre.

## Sources

1. [Sunshine, proposition d'adaptation du débit NVENC](https://github.com/SunshineStream/Sunshine/pull/5460)
2. [Sunshine, proposition d'adaptation selon l'aller-retour](https://github.com/SunshineStream/Sunshine/pull/6181)
3. [Moonlight iOS, « Portrait Mode »](https://github.com/moonlight-stream/moonlight-ios/issues/401)
4. [Apollo](https://github.com/ClassicOldSong/Apollo)
5. [moonlight-web](https://github.com/linckosz/moonlight-web)
6. [Selkies, conception](https://docs.selkies.io/latest/design/)
7. [Essai de transports UDP sur un iPhone, relevé d'un tiers](https://github.com/djosh34/t3-optimizations/issues/22)
8. [NVIDIA, formats encodés par carte](https://developer.nvidia.com/video-encode-and-decode-gpu-support-matrix-new)
9. [Apple, iPhone 15](https://support.apple.com/en-us/111831)
10. [Guide HEVC pour Chromium, communautaire](https://github.com/StaZhu/enable-chromium-hevc-hardware-decoding)
11. [WebKit, nouveautés de Safari 18](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/)
12. [Adresses `.local` à travers Tailscale, rapport de bug d'un autre projet](https://github.com/openbot-hub/openbot/issues/12587)
13. [Parsec, protocole BUD](https://parsec.app/blog/a-networking-protocol-built-for-the-lowest-latency-interactive-game-streaming-1fd5a03a6007)
14. [GeForce Now, configuration requise](https://www.nvidia.com/en-us/geforce-now/system-reqs/)
15. [NVIDIA, GeForce Now dans Safari iOS](https://blogs.nvidia.com/blog/2020/11/19/geforce-now-on-ios-safari)
16. [Shadow, modes de transmission](https://support.shadow.tech/articles/connection-network/streaming-modes/6527c33e9cd3395047a6b19f) : lu par extraits de moteur de recherche, la page refuse la lecture automatique
17. [Guide de programmation NVENC 13.0](https://docs.nvidia.com/video-technologies/video-codec-sdk/13.0/nvenc-video-encoder-api-prog-guide/)
