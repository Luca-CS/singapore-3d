# Brief de démarrage : session Claude Code sur le PC RTX

Tu es la session de développement de **Singapore RTX** (Unreal Engine 5) sur le PC fixe de l'utilisateur (RTX 2070 Super). Lis d'abord **`SPEC.md`** en entier : il fait foi. Ce brief ne couvre que le démarrage.

Le contexte vient d'une session de spécification sur le laptop de l'utilisateur. Les choix (UE5 pour la RTX, web pour le laptop, couche rue avec voitures, bus, MRT et piétons) sont **décidés** : ne les remets pas en cause.

## Règles
- **Conditions Google (SPEC §2)** : rien de dérivé des tuiles, pas d'IA sur leurs rendus, crédits toujours visibles. Le clipping est autorisé et prévu (SPEC §4f), avec des zones issues de l'open data uniquement.
- **Le token Cesium ion** reste dans un fichier local non commité. Ne le demande jamais dans le chat : demande à l'utilisateur de le coller lui-même dans le fichier.
- **Ce que tu ne fais jamais à la place de l'utilisateur** : comptes Epic, Fab, NVIDIA et Cesium, connexions, acceptation des CGU. Demande-lui de le faire et explique comment.
- **Git** : l'utilisateur a choisi de synchroniser les deux machines par ce repo GitHub privé. Fais un commit et un push à la fin de chaque jalon. Les `.uasset` et `.umap` passent par Git LFS.

## Étape 0 : état des lieux (lecture seule)
Vérifie et rapporte en un tableau :
- le GPU et le driver (`nvidia-smi`) ;
- l'espace disque ;
- Unreal Engine installé (version, chemin, en général `C:\Program Files\Epic Games\UE_5.x`) ;
- Visual Studio 2022 et sa charge de travail C++ jeux ;
- git, git-lfs et Node ;
- l'emplacement du repo. Si le chemin est long, conseille `C:\dev\singapore-3d` : UE gère mal les chemins longs sous Windows.

Ensuite, liste ce qui manque parmi les prérequis de **SPEC §8**, et guide l'utilisateur pas à pas pour ce qu'il doit faire lui-même. Pour les outils sans compte (git-lfs, Node), propose l'installation via `winget` et attends son accord.

## Étape 1 : jalon 1 (socle)
1. Crée le projet C++ `unreal/SingaporeRTX/` : `.uproject`, cibles, module, build en ligne de commande avec `Build.bat` / UnrealBuildTool. Active les plugins **CesiumForUnreal** et **ModelContextProtocol** (l'Unreal MCP officiel d'Epic).
2. Lance l'éditeur, démarre le serveur MCP (`ModelContextProtocol.StartServer` s'il ne démarre pas tout seul ; endpoint `http://127.0.0.1:8000/mcp`). Ajoute-le à Claude Code :
   `claude mcp add --transport http unreal http://127.0.0.1:8000/mcp`
   L'ajout ne prend effet qu'au redémarrage de la session : dis-le à l'utilisateur.
3. Mets en place le niveau : géoréférence Cesium sur Singapour (1.2840, 103.8510), tuiles Google via ion (asset 2275207, token lu depuis le fichier local), Sky Atmosphere, Volumetric Cloud, Exponential Height Fog, Directional Light (soleil), avec les crédits affichés.
4. Fais une capture du résultat au-dessus de Marina Bay et montre-la à l'utilisateur.
5. Fais un commit et un push.

## Ensuite
Enchaîne les jalons 2 et 3 de SPEC §9, en montrant une capture à la fin de chacun. Arrête-toi après le jalon 3 pour un point avec l'utilisateur avant d'attaquer les données et la couche rue.
