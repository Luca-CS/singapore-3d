// Teintes et habitudes de construction par quartier, relevées à l'œil sur des photos libres (docs/REFERENCES.md).
import { hash, KIND } from './shared.js';
import { SHUTTERS } from './mats.js';

// wall : façades ; shut : indices dans SHUTTERS ; orn : part de façades ornées ; deco : part d'Art déco ; home : part de maisons sans commerce ; spiral : escaliers en colimaçon sur l'arrière
const Q = [
  { n: 'katong', at: [5950, 3000], r: 1500, orn: 0.86, deco: 0.05, home: 0.8, spiral: 0.05, wall: [0xe79cc4, 0x58bccd, 0xcddc8c, 0xa3bde6, 0xe2905f, 0x5cb4de, 0xf5e39a, 0x9fd3ad, 0xf6f1e8, 0xf2bfae, 0xc3a2d6, 0xf0d27a], shut: [0, 1, 6, 7, 8, 13, 15, 5, 2] },
  { n: 'inde', at: [520, 2760], r: 760, orn: 0.5, deco: 0.2, home: 0.12, spiral: 0.35, wall: [0xf2c445, 0x3aa8ad, 0xe6789a, 0x84c066, 0xea8746, 0x5598d6, 0xf6f1e4, 0xdc6455, 0xa987c6, 0xf4dd96, 0xf3b7a0], shut: [7, 8, 9, 10, 11, 14, 6, 0, 12] },
  { n: 'glam', at: [880, 2010], r: 430, orn: 0.45, deco: 0.12, home: 0.05, spiral: 0.3, wall: [0xf5efdf, 0xf6e7b0, 0xf8f5ed, 0xecd5a6, 0xbcdcd9, 0xf3c8b0, 0xf0ead8], shut: [7, 8, 6, 9, 0, 13, 2] },
  { n: 'chinatown', at: [-760, -380], r: 800, orn: 0.42, deco: 0.12, home: 0.06, spiral: 0.12, wall: [0xf6f2e6, 0xf3e7c6, 0xf8f5ee, 0xe9dfc2, 0xcfdfd1, 0xf3d7c0, 0xb6d0d4, 0xecd09c, 0xe09a7e, 0xf6f2e6], shut: [0, 2, 3, 5, 6, 9, 0, 2] },
  { n: 'quais', at: [20, 230], r: 330, orn: 0.4, deco: 0.1, home: 0, spiral: 0.1, wall: [0xf6ecd0, 0xe8b48c, 0xb9d6d8, 0xf2d684, 0xf7f3ea, 0xd98f78, 0xc3d6a8, 0xb8c6e0], shut: [0, 1, 2, 6, 7, 9] },
  { n: 'clarke', at: [-580, 715], r: 200, orn: 0, deco: 0, home: 0, spiral: 0, wall: [0xe9b13f, 0xf0c766, 0xe39a4e, 0xf4e2b4, 0x9ccfc0, 0xd8877a, 0xb7a3d0, 0xf2d9a0], shut: [6, 0, 2, 7, 9, 5] },
  { n: 'geylang', at: [4150, 3050], r: 900, orn: 0.45, deco: 0.3, home: 0.4, spiral: 0.12, wall: [0xf4eedc, 0xf0dca8, 0xcfe0d2, 0xf2c9b4, 0xb7d3de, 0xe8d0a8, 0xd7e3b4], shut: [0, 2, 4, 1, 10, 5] },
];
/** Entrepôts de Clarke Quay : deux niveaux, façades ocre et pastel, toits de tuiles. OSM les donne en blocs commerciaux de 15 m. */
const GODOWNS = new Set([45070947, 45098752, 172597222, 172597223, 172597227, 9573321, 9573323]);
// Ensemble de CHIJMES : ailes blanches basses, toits de tuiles. [hauteur, niveaux]
const CONVENT = new Map([[97666815, [9.5, 2]], [97666816, [11.5, 3]], [97666817, [12, 2]], [183319245, [12.5, 3]], [183320721, [13, 3]]]);
// La ville lointaine n'a que des numéros abrégés (modulo 60000) : on vérifie aussi l'endroit.
const near = (b, e, n) => Math.hypot(b.e - e, b.n - n) < 260, short = (it) => new Map([...it].map(([k, v]) => [k % 60000, v])), G2 = short([...GODOWNS].map((k) => [k, 1])), C2 = short(CONVENT);
export function adapt(b) {
  const c = near(b, 115, 1230) ? C2.get(b.id % 60000) : null;
  if (near(b, -580, 715) && G2.has(b.id % 60000)) { b.k = KIND.shophouse; b.h = 10.2; b.lv = 2; b.rs = 3; b.rh = 0; b.col = null; b.quay = true; }
  else if (c) { b.k = KIND.colonial; [b.h, b.lv] = c; b.rs = 3; b.rh = 0; b.col = null; }
  else if (b.lv >= 1 && b.lv <= 4 && b.h > 11 && b.h <= 26 && !(b.mh > 0) && b.h / b.lv > 5.6 && (b.k === KIND.low || b.k === KIND.condo || b.k === KIND.office || b.k === KIND.colonial) && !/church|temple|mosque|terminal|station|hall|stadium|arena/i.test(b.name ?? '')) b.h = b.lv * 4.3 + 1.4; // hauteur OSM incompatible avec le nombre d'étages
  return b;
}
const REST = { n: '', orn: 0.35, deco: 0.35, home: 0.35, spiral: 0.06, wall: [0xf3e6c8, 0xeccaa0, 0xd8e4cf, 0xb8d5d1, 0xecb9a0, 0xf6f1e4, 0xc6d9e6, 0xe9d68a, 0xdc9d82, 0xf2dad0, 0xeae6dc], shut: [0, 1, 2, 3, 4, 5, 6, 10] };
export const quarterOf = (e, n) => { let b = REST, k = 1; for (const q of Q) { const d = Math.hypot(e - q.at[0], n - q.at[1]) / q.r; if (d < k) { k = d; b = q; } } return b; };
export const shutterOf = (q, h) => { const i = q.shut[Math.min(q.shut.length - 1, Math.floor(h * q.shut.length))]; return [i, SHUTTERS[i]]; };

// Immeubles du HDB : w mur, g travées de couleur (une sur « every »), a accent, band : filet tous les n étages, cor : garde-corps de coursive alternés, core : cage colorée en saillie, crown : fronton
const HDB = [
  { w: 0xf8f8f5, g: 0xbcc4ca, a: 0x2c66b4, every: 3, at: 2, band: 8 },
  { w: 0xf6ece8, g: 0xe39aa6, a: 0xb8475f, every: 5, at: 1, band: 0, cor: 0xcc6f80 },
  { w: 0xe9eae9, g: 0x868c91, a: 0xd2392a, every: 4, at: 1, band: 0, core: true },
  { w: 0xf8e8d2, g: 0xf2c4a2, a: 0x86aca4, every: 3, at: 1, band: 0, crown: true },
  { w: 0xf6f3eb, g: 0x9a7760, a: 0x5f4a3e, every: 4, at: 0, band: 10 },
  { w: 0xf4f5ea, g: 0xa4cc8e, a: 0x3a9059, every: 4, at: 2, band: 6, cor: 0x86b873 },
  { w: 0xf9f2da, g: 0xf4cb55, a: 0xdc8426, every: 5, at: 2, band: 6 },
  { w: 0xedf2f6, g: 0x7ca9d2, a: 0x2a5c94, every: 4, at: 3, band: 0, crown: true },
  { w: 0xf4f0ea, g: 0xc86a4e, a: 0x9c4632, every: 5, at: 1, band: 5, cor: 0xd88f74 },
];
// Tiong Bahru : barres basses des années 1930, blanches, auvents continus et briques
const BAHRU = { w: 0xfaf6ea, g: 0xf3ead4, a: 0xa85c42, every: 6, at: 0, band: 0, hood: true, spiral: true };
export const hdbOf = (e, n, h) => (h < 22 && Math.hypot(e + 2110, n - 110) < 420 ? BAHRU : HDB[Math.min(HDB.length - 1, Math.floor(hash(Math.round(e / 330) * 31 + Math.round(n / 330) * 17 + 5) * HDB.length))]);
