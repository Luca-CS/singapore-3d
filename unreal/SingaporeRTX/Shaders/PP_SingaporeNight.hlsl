// Corps du nœud Custom du matériau de post-process PP_SingaporeNight (SPEC §4a et §4c, jalon 3).
// Le script Scripts/build_materials.py lit ce fichier et construit le matériau autour.
//
// Ajouté à la couleur de la scène, avant le bloom :
//  - fenêtres procédurales la nuit sur les façades verticales des tuiles, au-dessus de 4 m :
//    grille 3,5 × 3,2 m, environ 35 % allumées ;
//  - étoiles dans le ciel dégagé, qui tournent avec l'heure sidérale.
// Le matériau Cesium des tuiles n'est pas touché : sa couche de clipping reste intacte.
// Nos propres objets (couche rue) écrivent un stencil ≥ 1 et ne reçoivent pas de fenêtres.
//
// Entrées :
//   SceneColor  float4  SceneTexture PostProcessInput0 (couleur pré-exposée)
//   Normal      float4  SceneTexture WorldNormal
//   Stencil     float4  SceneTexture CustomStencil
//   Depth       float   SceneDepth (cm)
//   WorldPos    float3  Absolute World Position (cm)
//   CamVec      float3  Camera Vector (du pixel vers la caméra)
//   BaseColor   float4  SceneTexture BaseColor
//   NightFactor, WindowIntensity, StarIntensity, GroundZ (cm), StarAngle (rad), CityAmbient
//   StarAxis    float3  pôle céleste dans le repère Unreal
// Sortie : float3, couleur de la scène modifiée.

float3 col = SceneColor.rgb;
float night = saturate(NightFactor);
if (night <= 0.001)
{
    return col;
}

// Dérivées calculées hors de toute branche divergente (sinon indéfinies).
float3 dpx = ddx(WorldPos);
float3 dpy = ddy(WorldPos);
float3 fwP = abs(dpx) + abs(dpy);

if (Depth < 1.0e8)
{
    // ---- Lueur de la ville sur les tuiles ----
    // La nuit, les façades restent éclairées par les rues et les vitrines : un éclairage
    // d'appoint orangé, fort près du sol, qui s'éteint avec la hauteur et la distance.
    if (Stencil.r < 0.5)
    {
        float h = max(WorldPos.z - GroundZ, 0.0);
        float lift = lerp(1.0, 0.3, saturate(h / 15000.0)) * exp(-Depth / 8.0e6);
        col += BaseColor.rgb * float3(1.0, 0.72, 0.48) * CityAmbient * night * lift;
    }

    // ---- Eau (stencil 2) : reflet orangé de la ville, plus fort en incidence rasante ----
    if (Stencil.r > 1.5)
    {
        float facing = saturate(dot(normalize(CamVec), float3(0.0, 0.0, 1.0)));
        float fres = pow(1.0 - facing, 4.0);
        col += float3(1.0, 0.70, 0.45) * CityAmbient * 0.35 * night * fres;
    }

    // ---- Fenêtres ----
    if (Stencil.r < 0.5)
    {
        // Les tuiles Google n'ont pas de normales utiles dans le G-buffer (tout pointe vers le haut) :
        // normale géométrique tirée des dérivées écran de la position, tournée vers la caméra.
        float3 n = cross(dpy, dpx);
        n = dot(n, n) > 1e-6 ? normalize(n) : float3(0.0, 0.0, 1.0);
        n = dot(n, CamVec) < 0.0 ? -n : n;
        float verticality = 1.0 - abs(n.z);
        float heightCm = WorldPos.z - GroundZ;
        float vert = smoothstep(0.70, 0.90, verticality);
        if (vert > 0.0 && heightCm > 400.0)
        {
            // Deux grilles fixes dans le monde (façades face à X et face à Y), mélangées en douceur
            // selon la normale. Pas d'arrondi d'azimut : avant, la grille sautait d'un triangle
            // bruité à l'autre et d'une image à l'autre (scintillement).
            float2 an = abs(n.xy);
            float wx = smoothstep(0.35, 0.65, an.x / (an.x + an.y + 1e-4));
            float3 lit[2];
            [unroll] for (int axis = 0; axis < 2; axis++)
            {
                float u = (axis == 0 ? WorldPos.y : WorldPos.x) / 350.0;
                float v = heightCm / 320.0;
                float2 cell = floor(float2(u, v));
                float2 f = frac(float2(u, v));
                float h = frac(sin(dot(cell + axis * 17.0, float2(12.9898, 78.233))) * 43758.5453);

                // Anticrénelage : bords adoucis selon l'empreinte du pixel, et au-delà d'une
                // demi-fenêtre par pixel, valeur moyenne de la façade.
                float fw = max((axis == 0 ? fwP.y : fwP.x) / 350.0, fwP.z / 320.0);
                float e = clamp(fw, 0.02, 0.5);
                float win = smoothstep(0.12 - e, 0.12 + e, f.x) * smoothstep(0.88 + e, 0.88 - e, f.x)
                          * smoothstep(0.20 - e, 0.20 + e, f.y) * smoothstep(0.80 + e, 0.80 - e, f.y);
                float warm = frac(h * 7.31);
                float3 tint = lerp(float3(0.80, 0.90, 1.00), float3(1.00, 0.74, 0.45), warm);
                float3 detail = h < 0.35 ? tint * lerp(0.35, 1.0, frac(h * 13.7)) * win : float3(0.0, 0.0, 0.0);
                float3 average = float3(0.90, 0.82, 0.72) * (0.35 * 0.675 * 0.41);
                lit[axis] = lerp(detail, average, saturate(fw * 1.5 - 0.25));
            }
            float fade = exp(-Depth / 2.5e6);              // la brume avale les fenêtres lointaines
            col += lerp(lit[1], lit[0], wx) * WindowIntensity * night * fade * vert;
        }
    }
}
else
{
    // ---- Étoiles ----
    float3 d = -normalize(CamVec);
    float3 k = normalize(StarAxis);
    float c = cos(StarAngle);
    float s = sin(StarAngle);
    float3 r = d * c + cross(k, d) * s + k * dot(k, d) * (1.0 - c);

    float3 p = r * 160.0;
    float3 cell = floor(p);
    float3 fp = frac(p);
    float3 hsh = frac(sin(float3(dot(cell, float3(127.1, 311.7, 74.7)),
                                 dot(cell, float3(269.5, 183.3, 246.1)),
                                 dot(cell, float3(113.5, 271.9, 124.6)))) * 43758.5453);
    float star = 0.0;
    if (hsh.x > 0.975)
    {
        float3 sp = 0.3 + 0.4 * hsh.yzx;
        float dist = length(fp - sp);
        float mag = pow(hsh.y, 5.0);
        star = smoothstep(0.16, 0.0, dist) * (0.15 + 3.0 * mag);
    }
    float aboveHorizon = smoothstep(0.02, 0.12, d.z);          // brume de l'horizon
    float lum = dot(col, float3(0.3, 0.59, 0.11));
    float clearSky = saturate(1.0 - lum * 12.0);              // nuages et ciel clair masquent les étoiles
    float3 starColor = lerp(float3(0.75, 0.85, 1.0), float3(1.0, 0.9, 0.75), hsh.z);
    col += starColor * star * StarIntensity * night * aboveHorizon * clearSky;
}
return col;
