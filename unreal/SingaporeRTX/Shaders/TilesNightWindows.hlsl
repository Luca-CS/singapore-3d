// Corps d'un nœud Custom du matériau maison des tuiles (SPEC §4a, jalon 3).
// Fenêtres procédurales la nuit : façades verticales au-dessus de 4 m,
// grille 3,5 × 3,2 m, environ 35 % de fenêtres allumées, émissives.
//
// Entrées du nœud Custom :
//   WorldPos   float3  position monde (cm), Absolute World Position
//   N          float3  normale monde (Pixel Normal WS)
//   Up         float3  verticale locale (≈ +Z près de l'origine de la géoréférence)
//   NightFactor float   0 le jour, 1 la nuit (dérivé de la hauteur du soleil)
//   GroundCm   float   altitude du sol de référence en cm (≈ 800 : géoïde + quais)
// Sortie : float3 émissif.

float3 Result = 0;
if (NightFactor > 0.001)
{
    float verticality = 1.0 - abs(dot(N, Up));        // 1 sur un mur, 0 sur un toit
    float heightCm = dot(WorldPos, Up) - GroundCm;
    if (verticality > 0.85 && heightCm > 400.0)
    {
        float3 tangent = normalize(cross(Up, N));
        float u = dot(WorldPos, tangent) / 350.0;       // 3,5 m entre fenêtres
        float v = heightCm / 320.0;                      // 3,2 m par étage
        float2 cell = floor(float2(u, v));
        float2 local = frac(float2(u, v));

        // Hash stable par cellule (et par façade, via l'orientation).
        float facade = floor(atan2(N.y, N.x) * 4.0);
        float h = frac(sin(dot(cell + facade * 17.0, float2(12.9898, 78.233))) * 43758.5453);

        float inWindow = step(0.15, local.x) * step(local.x, 0.85) * step(0.2, local.y) * step(local.y, 0.8);
        if (h < 0.35 && inWindow > 0.0)
        {
            // Teintes d'intérieur : blanc froid (bureaux) à blanc chaud (logements).
            float warm = frac(h * 7.31);
            float3 tint = lerp(float3(0.85, 0.92, 1.0), float3(1.0, 0.78, 0.5), warm);
            float intensity = lerp(2.0, 6.0, frac(h * 13.7));
            Result = tint * intensity * NightFactor * smoothstep(0.85, 0.95, verticality);
        }
    }
}
return Result;
