// Heures d'ouverture par genre de boutique (ordre de SHOP dans street.js), les mêmes pour les rideaux (nuanceur), les étals (sommets) et les gens (JS).
export const HOURS = [[7.5, 22], [10, 22.2], [11, 21.2], [8, 22], [10.5, 20.5], [11, 21], [10.5, 19.7], [10.5, 20.2], [9, 18.6], [9, 18.4], [7, 20.4], [9, 19.6], [12, 26], [8.5, 20.4]];
/** marque d'un objet sorti par une boutique : 64 + genre × 8 + variante ; la variante (0 à 7) décale les horaires, 7 : ouvert toute la nuit (épicerie, restaurant) */
export const TAG = 64, tagOf = (t, rs) => TAG + t * 8 + (rs % 8);
/** 0 : ouvert, 1 : fermé ; le rideau met six minutes de l'heure du jeu à descendre */
export function shutAt(t, k, h) {
  if (k === 7 && t < 2) return 0; const [a, b] = HOURS[t], o = a + ((k % 4) - 1.5) * 0.33, d = b + (Math.floor(k / 2) - 1.5) * 0.4 - o, x = (((h - o) % 24) + 24) % 24; return x < d ? 1 - Math.min(1, Math.min(x, d - x) * 10) : 1;
}
export const SHUT_WGSL = `
fn shutAt(t: f32, k: f32, h: f32) -> f32 {
  var H = array<vec2<f32>, ${HOURS.length}>(${HOURS.map(([a, b]) => `vec2<f32>(${a.toFixed(2)}, ${b.toFixed(2)})`).join(', ')});
  let i = clamp(i32(round(t)), 0, ${HOURS.length - 1}); if (k > 6.5 && i < 2) { return 0.0; }
  let o = H[i].x + (k - floor(k / 4.0) * 4.0 - 1.5) * 0.33; let d = H[i].y + (floor(k / 2.0) - 1.5) * 0.4 - o; let x = fract((h - o) / 24.0) * 24.0;
  return select(1.0, 1.0 - min(1.0, min(x, d - x) * 10.0), x < d);
}`;
