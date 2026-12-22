// Tours et immeubles de bureaux sans modèle propre : une vingtaine de types relevés à l'œil sur des photos libres (docs/REFERENCES.md), couronnements, jardins suspendus.
// Le choix ne dépend que du numéro du bâtiment : la version proche et la version lointaine tombent toujours sur le même.
import { M } from './mats.js';
import { Wall } from './mesh.js';
import { volume, offset, orient, hedge, rib, ring, tone } from './towers.js';

const STONE = [0xd8cbb4, 0xcbb59c, 0xb99f8a, 0xc4b8b0, 0xa88b7c, 0xe2ddd0, 0x9d9488, 0x8d6f60], METAL = [0xe6e8e8, 0xcfd4d6, 0xb4bbbf, 0x8e979c, 0xd9d2c2, 0xeceae4], DARK = [0x3c4246, 0x54483c, 0x4b565c, 0x2f3a42], GLASS = [0x5f8198, 0x6f9aa6, 0x4a6a74, 0x7d98a2, 0x5a8a80, 0x86a5b6, 0x3e5768, 0x94a79a, 0x7a6a58], WHITE = [0xf1efe8, 0xe9e4d8, 0xf5f3ee, 0xdfe2e2, 0xe6d8c4], WARM = [0xc98b5e, 0xa8563f, 0x8a6f58, 0xd0b48c, 0x6f7f88];
const P = M.plaster, G = M.gloss;
const BUREAUX = [
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), st: 16, bay: 3, fh: 4, rib: [0.38 + 0.16 * r(3), 0.2 + 0.35 * r(4)] }),                  // rubans clairs
  (r, q) => ({ c: q(STONE, 1), g: 0x4a565c, st: 16, bay: 3, fh: 3.9, rib: [0.5, 0.28], mr: P }),                                        // rubans de pierre
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), bay: 1.6, fh: 4.1, fin: [1.6, 0.34, 0.06, q(METAL, 5)] }),                               // lames fines et serrées
  (r, q) => ({ c: q(DARK, 1), g: q(GLASS, 2), bay: 1.5, fh: 4, fin: [3, 0.55, 0.11, q(DARK, 5)] }),                                     // montants sombres
  (r, q) => ({ c: q(STONE, 1), st: 17, bay: 2.35 + 0.8 * r(3), fh: 3.9, mw: G }),                                                       // granit percé
  (r, q) => ({ c: q(WHITE, 1), st: 18, bay: 3 + 0.8 * r(3), fh: 3.9, mw: P }),                                                          // grille profonde
  (r, q) => ({ c: q([...STONE, ...WHITE], 1), st: 19, bay: 2.6 + 0.7 * r(3), fh: 3.9, mw: P }),                                         // fentes verticales
  (r, q) => ({ c: q(GLASS, 2), g: q(GLASS, 2), bay: 1.5, fh: 4.1, cs: r(3) < 0.5 ? 4 : 40 }),                                           // verre lisse
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), bay: 1.8, fh: 4, rib: [0.1, 0.7 + 0.4 * r(3)], low: 0 }),                                // brise-soleil minces
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), bay: 1.5, fh: 4.2, cs: 43 }),                                                            // verre et plantes
  (r, q) => ({ c: q(WARM, 1), g: 0x55666c, st: 16, bay: 3, fh: 3.8, rib: [0.3, 0.45], mr: G }),                                         // allèges de couleur
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), bay: 4.6, fh: 4, cs: 46 }),                                                              // résille en losanges
];
const RESIDENCES = [
  (r, q) => ({ c: q(WHITE, 1), g: 0x4a5a62, st: 16, bay: 3.4, fh: 3.1, rib: [0.32, 1.15], mr: P, mw: P }),                               // balcons filants
  (r, q) => ({ c: q(WHITE, 1), st: 18, bay: 3.6, fh: 3.2, mw: P }),                                                                     // loggias
  (r, q) => ({ c: q([...WHITE, ...WARM], 1), st: 17, bay: 3.2, fh: 3.1, mw: P }),                                                       // baies carrées
  (r, q) => ({ c: q(WHITE, 1), g: q(GLASS, 2), bay: 3.2, fh: 3.2, fin: [3.4, 0.8, 0.13, q(WHITE, 5)] }),                                // refends clairs
  (r, q) => ({ c: q(WHITE, 1), st: 20, bay: 3.4, fh: 3.1, mw: P }),                                                                     // balcons serrés
];
const PASTEL = [0xf1ebde, 0xe6cfae, 0xf6f3ea, 0xcfd9d3, 0xe2c0a2, 0xf0e2bc, 0xc3cdd0, 0xead9cf, 0xb9cdd6, 0xd9a88c, 0xa9bfa8];
const BAS = [ // immeubles bas des années 60 à 90
  (r, q) => ({ c: q(PASTEL, 1), g: 0x52636a, st: 16, bay: 3, fh: 3.5, rib: [0.52, 0.3], mr: P, mw: P }),                                 // fenêtres en bandeau
  (r, q) => ({ c: q(PASTEL, 1), g: 0x4d5d64, st: 16, bay: 3, fh: 3.4, rib: [0.36, 0.85], mr: P, mw: P }),                                // coursives abritées
  (r, q) => ({ c: q(WARM, 1), st: 17, bay: 3.2, fh: 3.5, mw: M.brick }),                                                                // brique et baies carrées
  (r, q) => ({ c: q(WHITE, 1), st: 18, bay: 3.4, fh: 3.5, mw: P }),                                                                     // claustra de béton
  (r, q) => ({ c: q(PASTEL, 1), g: 0x55666c, bay: 3, fh: 3.5, fin: [1.7, 0.6, 0.09, q(PASTEL, 5)] }),                                   // ailettes brise-soleil
  (r, q) => ({ c: q(STONE, 1), st: 19, bay: 2.6, fh: 3.5, mw: P }),                                                                     // fentes verticales
];
const GALERIES = [ // centres commerciaux
  (r, q) => ({ c: q(METAL, 1), g: q(GLASS, 2), bay: 2.4, fh: 5, cs: 40 }),
  (r, q) => ({ c: q([...METAL, ...WHITE], 1), st: 23, bay: 3.2, fh: 5, mw: P }),
  (r, q) => ({ c: q(PASTEL, 1), g: q(GLASS, 2), bay: 2, fh: 5, fin: [1.3, 0.5, 0.08, q([...WARM, ...METAL], 5)] }),
  (r, q) => ({ c: q([...WHITE, ...WARM], 1), g: 0x55666c, st: 16, bay: 3, fh: 5, rib: [0.6, 0.4], mr: undefined, mw: P }),
  (r, q) => ({ c: q(STONE, 1), st: 19, bay: 3.4, fh: 5, mw: P }),
];
/** contour rentré de d, ou rien si un pan se retourne */
function inset(p, d) { const o = offset(p, -d); return o.every((a, i) => { const j = (i + 1) % o.length, b = o[j], e = p[i], f = p[j]; const l = Math.hypot(f[0] - e[0], f[1] - e[1]); return ((b[0] - a[0]) * (f[0] - e[0]) + (b[1] - a[1]) * (f[1] - e[1])) / l > 0.8; }) ? o : null; }
const thin = (p) => { const o = p.filter((a, i) => { const b = p[(i + p.length - 1) % p.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.7; }); return o.length > 2 ? o : p; };

/** S : tirage propre au bâtiment ; home : immeuble d'habitation */
export function dressOf(S, home, col, low = 0) {
  const L = low === 2 ? GALERIES : low ? BAS : home ? RESIDENCES : BUREAUX, r = (i) => S(200 + i), q = (a, i) => a[Math.min(a.length - 1, Math.floor(S(210 + i) * a.length))];
  if (L === BUREAUX && col !== null && col !== undefined && (col & 255) > ((col >> 16) & 255) + 18) { const o = BUREAUX[[2, 3, 7, 8, 11][Math.min(4, Math.floor(S(70) * 5))]](r, q); o.g = tone(col, 0.95); if (!o.fin && !o.rib) o.c = o.g; return o; } // un bleu d'OSM décrit le verre, jamais un mur peint
  const o = L[Math.min(L.length - 1, Math.floor(S(70) * L.length))](r, q);
  if (col !== null && col !== undefined) { if (o.st !== undefined && !(((col >> 8) & 255) < 90)) o.c = col; else if (o.g !== undefined) o.g = tone(col, 0.82); } // couleur connue d'OSM
  return o;
}
/** corps de la tour au-dessus du rez-de-chaussée y0 ; la hauteur totale reste celle des données */
export function highrise(m, b, lod, y0, S, area, D) {
  const p = orient(thin(b.p)), H = b.h, seed = Math.floor(S(72) * 250), Q = { ...D, seed }, near = lod === 0, rise = H - y0; const small = area < 380 || rise < 22;
  const kind = small ? 0 : Math.floor(S(73) * 5); let i1 = small ? null : inset(p, Math.min(4.5, Math.sqrt(area) * 0.09)); const crown = i1 ? [4.2, 7, 2 * D.fh, 6.5, 5][kind] : 0; const top = H - crown;
  const terr = !small && rise > 62 && area > 620 && S(74) < 0.42 ? inset(p, 2.4) : null; const o = { yr: y0, par: 1.1 };
  if (terr) { // un ou deux jardins suspendus
    const cut = rise > 130 && S(75) < 0.6 ? [0.36, 0.7] : [0.42 + 0.2 * S(76)]; let y = y0; for (const c of cut) { const a = y0 + Math.round((rise * c) / D.fh) * D.fh, z = a + 2 * D.fh; volume(m, p, y, a, Q, lod, o); volume(m, terr, a - 1, z, { c: 0x6d7678, g: 0x4a5a60, bay: 2, fh: D.fh, cs: 4, seed }, lod, { par: 0, cap: null, yr: a }); hedge(m, p, a - 1, lod ? 5 : 2.4, 1.5, lod, -1.3); if (near) for (const g of inset(p, 1) ?? []) m.cyl(g[0], g[1], a - 1, z, 0.45, 0.45, 10, 0xd6d4cc, M.plaster); y = z; }
    volume(m, p, y, top, Q, lod, o);
  } else volume(m, p, y0, top, Q, lod, o);
  if (!i1) { if (area > 160 && rise > 12) { const q = inset(p, Math.sqrt(area) * 0.22); if (q) volume(m, q, H - 1, H + 2.6, { c: 0xb9bbb7, plain: () => true, mw: M.metal }, lod, { par: 0.3 }); } return; }
  const rail = (k, y, d, c) => { const R = ring(p); for (const w of R.W) if (w.len > 0.5) rib(m, w, -0.05, w.len + 0.05, y - k, y, d, c, M.paint, 120, seed); };
  const back = (y, z, c, mt) => { for (let i = 0; i < p.length; i++) { const a = p[i], e = p[(i + 1) % p.length], v = new Wall(...e, ...a); v.face(m, 0, v.len, y, z, 0.35, c, mt, 4, seed, 0, [0, 0, Math.max(1, Math.round(v.len / 1.6)), 2]); } };
  if (kind === 0) volume(m, i1, top - 1, H, { c: 0xaeb2b1, plain: () => true, mw: M.metal }, lod, { par: 0.6 }); // local technique
  else if (kind === 1) { volume(m, p, top, H, { c: D.g ?? 0x6f8a96, g: D.g ?? 0x6f8a96, bay: 1.6, fh: 3.5, cs: 4, seed }, lod, { cap: null, par: 0 }); back(top - 1, H, D.g ?? 0x6f8a96, M.curtain); rail(0.5, H, 0.3, D.c); volume(m, i1, top - 1, top + 3.4, { c: 0xa5a9a8, plain: () => true, mw: M.metal }, lod, { par: 0.4 }); } // écran de verre
  else if (kind === 2) { volume(m, i1, top - 1, top + D.fh, Q, lod, { yr: y0, par: 1 }); const i2 = inset(i1, Math.min(4, Math.sqrt(area) * 0.09)); if (i2) volume(m, i2, top + D.fh - 1, H, Q, lod, { yr: y0, par: 1 }); hedge(m, p, top - 1, lod ? 6 : 3, 1.1, lod, -1.6); } // gradins plantés
  else if (kind === 3) { const R = ring(p), n = Math.max(6, Math.round(R.L / (lod ? 7 : 3.4))); for (let i = 0; i < n; i++) { const g = R.at((i / n) * R.L); m.box(g[0] - g[2] * 0.3, g[1] - g[3] * 0.3, top - 1, H, 0.32, 0.32, Math.atan2(-g[3], g[2]), D.c, M.paint, 120); } rail(0.9, H, 0.25, D.c); back(H - 0.9, H, D.c, M.plaster); volume(m, i1, top - 1, top + 3, { c: 0xa5a9a8, plain: () => true, mw: M.metal }, lod, { par: 0.4 }); } // couronne ajourée
  else { rail(1.6, top + 0.2, 0.8, tone(D.c, 1.04)); volume(m, i1, top - 1, H - 1.4, { c: D.g ?? 0x55686f, g: D.g ?? 0x55686f, bay: 1.6, fh: 3.6, cs: 4, seed }, lod, { par: 0.2 }); const c = offset(i1, 1.3); volume(m, c, H - 1.4, H, { c: D.c, plain: () => true, mw: M.plaster }, lod, { par: 0.3 }); } // attique sous une dalle
  if (rise > 60 && S(77) < 0.4) { const col = [0xffd9a0, 0xdfeaff, 0x9cc4ff, 0xffe9c8][Math.floor(S(78) * 4)]; for (const w of ring(offset(p, 0.05)).W) if (w.len > 2) w.face(m, 0.2, w.len - 0.2, top - 1.9, top - 1.45, 0.32, col, M.light, 1, 0); } // filet de lumière au couronnement
  if (H > 95) for (const g of [p[0], p[Math.floor(p.length / 2)]]) m.box(g[0], g[1], H, H + 0.7, 0.22, 0.22, 0, 0xff2a1a, M.light, 1); // balisage aérien
}
