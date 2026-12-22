// Relief du quartier au mètre près : hauteur et couleur des bâtiments, houppiers, nature du sol, vitrines. Sert à la lumière indirecte et aux reflets (gi.js).
import { KIND } from './shared.js';
const N = 256;
/** couleur moyenne des sols, par nature (ordre de G dans shared.js) */
const SOIL = [[92, 92, 94], [98, 97, 95], [158, 152, 143], [150, 142, 130], [164, 158, 148], [78, 96, 46], [80, 98, 48], [190, 172, 134], [84, 104, 50], [120, 96, 84], [96, 150, 170], [58, 74, 36], [122, 100, 74], [44, 66, 70], [146, 142, 134], [150, 78, 62]];
const GLOW = { [KIND.shophouse]: 200, [KIND.mall]: 255, [KIND.hdb]: 70, [KIND.office]: 120, [KIND.glass]: 130, [KIND.colonial]: 90, [KIND.condo]: 40, [KIND.house]: 25, [KIND.temple]: 80 };

/** remplit un polygone (x, z locaux) ; la plus grande hauteur gagne */
export function fillPoly(R, p, h, c, glow) {
  const n = p.length / 2, H = Math.min(65535, Math.round(h * 128)); let z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { z0 = Math.min(z0, p[i * 2 + 1]); z1 = Math.max(z1, p[i * 2 + 1]); } const xs = [];
  for (let j = Math.max(0, Math.ceil(z0 + 127.5)); j <= Math.min(N - 1, Math.floor(z1 + 127.5)); j++) {
    const z = j - 127.5; xs.length = 0; for (let i = 0, k = n - 1; i < n; k = i++) { const a = p[k * 2 + 1], b = p[i * 2 + 1]; if (a <= z !== b <= z) xs.push(p[k * 2] + ((z - a) / (b - a)) * (p[i * 2] - p[k * 2])); } xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil(xs[q] + 127.5)); i <= Math.min(N - 1, Math.floor(xs[q + 1] + 127.5)); i++) { const k = (j * N + i) * 4; if (R.h[k] * 256 + R.h[k + 1] >= H) continue; R.h[k] = H >> 8; R.h[k + 1] = H & 255; R.c[k] = c[0]; R.c[k + 1] = c[1]; R.c[k + 2] = c[2]; R.c[k + 3] = glow; }
  }
}
export const glowOf = (b) => (b.hawker || b.shops ? 255 : (GLOW[b.k] ?? 12));

/** relief d'une cellule ; over : bâtiments qui débordent sur les voisines */
export function relief(c, surf, tints) {
  const R = { h: new Uint8Array(N * N * 4), c: new Uint8Array(N * N * 4) }, over = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const s = SOIL[surf[(255 - j) * N + i]] ?? SOIL[14], k = (j * N + i) * 4; R.c[k] = s[0]; R.c[k + 1] = s[1]; R.c[k + 2] = s[2]; }
  for (const b of c.b) { if (b.k === KIND.roof || b.mh > 2.4 || b.h < 1.5) continue; const p = b.p.flat(), col = tints.get(b) ?? [190, 184, 172], g = glowOf(b); fillPoly(R, p, b.h, col, g); if (p.some((v) => Math.abs(v) > 128)) over.push([p, b.h, col, g]); }
  const T = c.tr; for (let i = 0; i < T.length; i += 4) { // houppiers : sommet et base, par pas de 25 cm
    const x = T[i] / 100, z = -T[i + 1] / 100, H = Math.max(3, T[i + 2] > 45 ? 12 : T[i + 2]), k = T[i + 3], r = [0.5, 0.32, 0.2, 0.36, 0.2, 0.2][k] * H, top = Math.min(255, H * 0.93 * 4), low = H * [0.55, 0.38, 0.35, 0.3, 0.7, 0.7][k] * 4;
    for (let b = Math.max(0, Math.floor(z - r + 128)); b <= Math.min(N - 1, z + r + 128); b++) for (let a = Math.max(0, Math.floor(x - r + 128)); a <= Math.min(N - 1, x + r + 128); a++) { if ((a - 127.5 - x) ** 2 + (b - 127.5 - z) ** 2 > r * r) continue; const q = (b * N + a) * 4; if (R.h[q + 2] < top) { R.h[q + 2] = top; R.h[q + 3] = low; } }
  }
  return { ...R, over };
}
