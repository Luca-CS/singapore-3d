// Matériaux calculés (aucune photo, aucun téléchargement). Chaque couche : albédo + rugosité, puis normale + hauteur + occlusion.
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/web/public/tex');
await mkdir(OUT, { recursive: true });
const N = 1024;
const only = process.argv[2];

// ── Bruit raccordable ──
const h2 = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const sm = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t, sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), step = (a, b, x) => sm(sat((x - a) / (b - a)));
const mod = (a, n) => ((a % n) + n) % n;
function noise(u, v, p, s) { const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j); const g = (a, b) => h2(mod(a, p), mod(b, p), s); return lerp(lerp(g(i, j), g(i + 1, j), fx), lerp(g(i, j + 1), g(i + 1, j + 1), fx), fy); }
/** bruit étiré, périodes différentes sur chaque axe */
function noise2(u, v, px, py, s) { const x = u * px, y = v * py, i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j); const g = (a, b) => h2(mod(a, px), mod(b, py), s); return lerp(lerp(g(i, j), g(i + 1, j), fx), lerp(g(i, j + 1), g(i + 1, j + 1), fx), fy); }
function fbm(u, v, p, s, o = 5, g = 0.5) { let a = 0, w = 1, t = 0; for (let i = 0; i < o; i++) { a += noise(u, v, p, s + i) * w; t += w; w *= g; p *= 2; } return a / t; }
/** Voronoï raccordable → [distance au plus proche, écart avec le second, identifiant]. */
function vor(u, v, p, s, jit = 1) { const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, id = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const cx = mod(i + dx, p), cy = mod(j + dy, p); const px = i + dx + 0.5 + (h2(cx, cy, s) - 0.5) * jit, py = j + dy + 0.5 + (h2(cx, cy, s + 77) - 0.5) * jit; const d = Math.hypot(px - x, py - y); if (d < a) { b = a; a = d; id = cx * 4099 + cy; } else if (d < b) b = d; } return [a, b - a, id]; }
const hx = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

/** Fissures : crêtes d'un Voronoï déformé, présentes par endroits. */
const crack = (u, v, p, s, w) => { const q = 0.03; const du = (fbm(u, v, 8, s + 5, 4) - 0.5) * q, dv = (fbm(u, v, 8, s + 9, 4) - 0.5) * q; const [, e] = vor(mod(u + du, 1), mod(v + dv, 1), p, s); return (1 - step(0, w, e)) * step(0.52, 0.6, fbm(u, v, 3, s + 21, 3)); };
/** Dalles : [distance au joint en m, id, u local, v local]. */
const slabs = (u, v, size, w, h, bond) => { const y = v * size, r = Math.floor(y / h); const x = u * size + (bond ? (mod(r, 2) * w) / 2 : 0), c = Math.floor(x / w); const fx = x - c * w, fy = y - r * h; return [Math.min(fx, w - fx, fy, h - fy), mod(c, Math.round(size / w)) * 131 + mod(r, Math.round(size / h)), fx / w, fy / h]; };

// f(u, v) → [couleur, rugosité, hauteur en mètres]. size = côté de la tuile en mètres.
const LAYERS = [
  { n: 'asphalt', size: 5, f(u, v) { const [d, e, id] = vor(u, v, 380, 1); const [d2, , id2] = vor(u, v, 230, 2); const big = fbm(u, v, 3, 3, 5); const st = h2(id, 5, 1); let c = mix(hx('#4b4d50'), hx('#8e8b86'), st > 0.9 ? 0.3 : st * 0.14); c = mul(c, 0.84 + 0.24 * big); if (h2(id2, 1, 9) > 0.95 && d2 < 0.3) c = mix(c, hx('#a7a29a'), 0.22); const k = crack(u, v, 3, 40, 0.012) * step(0.5, 0.62, fbm(u, v, 2, 77, 3)), oil = step(0.63, 0.8, fbm(u, v, 5, 60, 4)); c = mul(c, (1 - 0.4 * k) * (1 - 0.16 * oil)); return [c, 0.9 - 0.12 * oil - st * 0.05, (1 - d) * 0.0035 * step(0, 0.2, e) - k * 0.006 + big * 0.002]; } },
  { n: 'service', size: 6, f(u, v) { const [d, , id] = vor(u, v, 220, 11); const big = fbm(u, v, 3, 13, 5); const st = h2(id, 5, 2); let c = mix(hx('#5c5b59'), hx('#a09a90'), st > 0.82 ? 0.5 : st * 0.2); c = mul(c, 0.8 + 0.34 * big); const pa = step(0.6, 0.605, fbm(u, v, 2, 17, 2)); c = mul(c, 1 - 0.18 * pa); const k = Math.max(crack(u, v, 7, 44, 0.013), crack(u, v, 17, 45, 0.018) * 0.6); const moss = step(0.6, 0.85, fbm(u, v, 6, 66, 5)); c = mix(mul(c, 1 - 0.38 * k), hx('#5b6148'), moss * 0.25); return [c, 0.92, (1 - d) * 0.003 - k * 0.006 + pa * 0.002]; } },
  { n: 'sidewalk', size: 2.4, f(u, v) { const [e, id, lu] = slabs(u, v, 2.4, 0.6, 0.3, true); const g = vor(u, v, 240, 5); const t = h2(id, 1, 7); const j = 1 - step(0.002, 0.006, e); let c = mix(hx('#b1a797'), hx('#97908a'), t); c = mul(c, 0.9 + 0.16 * h2(g[2], 2, 3)); const dirt = fbm(u, v, 4, 31, 5); c = mix(mul(c, 0.86 + 0.2 * dirt), hx('#5d574e'), j * 0.7 + (1 - step(0, 0.04, e)) * 0.12); void lu; return [c, 0.82 + 0.1 * dirt, -j * 0.004 + (t - 0.5) * 0.0012 + h2(g[2], 4, 3) * 0.0004]; } },
  { n: 'path', size: 3, f(u, v) { const y = v * 3, e = Math.min(mod(y, 1.5), 1.5 - mod(y, 1.5)); const j = 1 - step(0.003, 0.009, e); const br = noise(u, v, 512, 3) * 0.5 + noise(u, v * 1, 256, 4) * 0.5; const d = fbm(u, v, 4, 8, 6); const k = crack(u, v, 3, 50, 0.005) * 0.7; let c = mul(hx('#b8b2a5'), 0.8 + 0.22 * d + 0.07 * br); const moss = step(0.55, 0.9, fbm(u, v, 5, 91, 5)); c = mix(mul(c, 1 - 0.55 * Math.max(j, k)), hx('#6b6b55'), moss * 0.3); return [c, 0.9, br * 0.0009 - Math.max(j, k) * 0.004]; } },
  { n: 'plaza', size: 3.6, f(u, v) { const [e, id] = slabs(u, v, 3.6, 0.6, 0.6, false); const [, , g] = vor(u, v, 300, 6); const t = h2(id, 3, 9), s = h2(g, 1, 5); const j = 1 - step(0.0015, 0.005, e); let c = mix(hx('#a9a39c'), hx('#c2b8aa'), t); c = mix(c, s > 0.8 ? hx('#5f5b58') : hx('#e2dcd2'), s > 0.8 ? 0.4 : s * 0.25); c = mul(c, 0.9 + 0.13 * fbm(u, v, 3, 5, 5)); return [mul(c, 1 - 0.5 * j), 0.6 + s * 0.15, -j * 0.003 + s * 0.0003]; } },
  { n: 'grass', size: 4, f(u, v) { const a = fbm(u, v, 5, 1, 5), b = noise(u, v, 256, 7), b2 = noise(u, v, 400, 17), w = fbm(u, v, 12, 9, 4); let c = mix(hx('#47662a'), hx('#7a9440'), sat(b * 0.55 + b2 * 0.3 + a * 0.35 - 0.12)); c = mix(c, hx('#a59c5e'), step(0.55, 0.85, w) * 0.4); c = mix(c, hx('#6e5a40'), step(0.66, 0.82, a) * 0.5); return [mul(c, 0.72 + 0.4 * b), 0.95, (b * 0.6 + b2 * 0.4) * 0.03 + a * 0.02]; } },
  { n: 'forest', size: 4, f(u, v) { const [d, , id] = vor(u, v, 46, 3); const [d2, , id2] = vor(u, v, 70, 4); const a = fbm(u, v, 5, 8, 6); let c = mix(hx('#4a3a28'), hx('#2f2a1c'), a); const l = h2(id, 1, 1), m = h2(id2, 1, 2); if (d < 0.36) c = mix(c, l > 0.5 ? hx('#8a6a3c') : hx('#5d6b34'), 0.75); if (d2 < 0.3) c = mix(c, m > 0.5 ? hx('#6e4a2a') : hx('#40602c'), 0.7); return [mul(c, 0.75 + 0.5 * noise(u, v, 128, 3)), 0.95, (d < 0.36 ? 0.012 * (1 - d) : 0) + (d2 < 0.3 ? 0.008 : 0) + a * 0.02]; } },
  { n: 'sand', size: 3, f(u, v) { const a = fbm(u, v, 6, 1, 6), g = noise(u, v, 512, 2); return [mul(mix(hx('#d6bd8c'), hx('#c0a470'), a), 0.86 + 0.18 * g), 0.95, a * 0.03 + g * 0.001]; } },
  { n: 'court', size: 3, f(u, v) { const g = noise(u, v, 512, 2), a = fbm(u, v, 3, 1, 5); return [mul([0.86, 0.86, 0.86], 0.82 + 0.12 * a + 0.1 * g), 0.88, g * 0.0008]; } },
  { n: 'plaster', size: 4, f(u, v) { const a = fbm(u, v, 3, 1, 6), g = fbm(u, v, 64, 5, 3), st = fbm(u, v * 0.0 + 0.3, 40, 9, 3) * step(0.45, 0.75, fbm(u, v, 4, 12, 3)); const k = crack(u, v, 4, 70, 0.01); const m = 0.86 + 0.1 * a + 0.05 * g - 0.13 * st - 0.11 * k; return [[m, m * 0.99, m * 0.97], 0.86 + 0.06 * g, g * 0.0016 + a * 0.004 - k * 0.002]; } },
  { n: 'rooftile', size: 2.4, f(u, v) { const x = u * 2.4, y = v * 2.4, w = 0.2, h = 0.3; const c0 = Math.floor(x / w), r0 = Math.floor(y / h), fx = x / w - c0, fy = y / h - r0; const id = mod(c0, 12) * 97 + mod(r0, 8); const t = h2(id, 2, 5); const cur = Math.pow(Math.sin(fx * Math.PI), 0.7); let c = mix(hx('#9c5336'), hx('#c07a52'), t); c = mix(c, hx('#5c4a3e'), step(0.5, 0.8, fbm(u, v, 5, 6, 5)) * 0.55); const lip = 1 - step(0, 0.1, fy); c = mul(c, (0.62 + 0.42 * cur) * (1 - 0.45 * lip)); return [c, 0.88, cur * 0.045 + fy * 0.02 + t * 0.003]; } },
  { n: 'concrete', size: 4, f(u, v) { const a = fbm(u, v, 4, 1, 6), g = fbm(u, v, 90, 5, 2); const [d] = vor(u, v, 60, 9); const hole = d < 0.09 ? 1 : 0; const st = fbm(u, 0.2, 30, 9, 4) * step(0.4, 0.8, fbm(u, v, 3, 12, 3)); const m = 0.7 + 0.16 * a + 0.06 * g - 0.15 * st - 0.2 * hole; return [[m, m * 0.985, m * 0.955], 0.86, g * 0.001 + a * 0.002 - hole * 0.002]; } },
  { n: 'wood', size: 1.2, f(u, v) { const g = fbm(u * 1, v, 64, 3, 2), l = fbm(mod(u + 0.02 * fbm(u, v, 4, 5, 3), 1), v * 0.0 + 0.4, 90, 6, 3); const m = 0.78 + 0.16 * l + 0.06 * g; return [[m, m, m], 0.6 + 0.15 * l, l * 0.0012]; } },
  { n: 'metal', size: 2, f(u, v) { const x = mod(u * 2, 0.2) / 0.2; const r = step(0, 0.18, x) - step(0.42, 0.6, x); const a = fbm(u, v, 4, 5, 5); const rust = step(0.62, 0.85, fbm(u, v, 5, 25, 5)); const c = mix(mul([0.74, 0.76, 0.77], 0.82 + 0.2 * a), hx('#7d553a'), rust * 0.35); return [mul(c, 0.86 + 0.14 * r), 0.5 + 0.3 * rust, r * 0.03]; } },
  { n: 'bark', size: 1, f(u, v) { // sillons verticaux, plaques allongées
    const q = u + 0.045 * (fbm(u, v, 3, 3, 4) - 0.5); const rid = (px, py, s) => Math.abs(2 * noise2(q, v, px, py, s) - 1); const a = rid(16, 3, 5), b = rid(34, 7, 8), g = noise2(u, v, 160, 40, 3), z = rid(9, 14, 12); const f = step(0.02, 0.5, a * 0.75 + b * 0.35) * (0.72 + 0.28 * step(0, 0.16, z)); const t = fbm(u, v, 4, 31, 4); const c = mul(mix(hx('#41382f'), mix(hx('#75695b'), hx('#8f8577'), t), f), 0.88 + 0.2 * g); const li = step(0.58, 0.8, fbm(u, v, 5, 33, 5)); return [mix(c, hx('#8b9378'), li * 0.3), 0.95, f * 0.016 + g * 0.002]; } },
  { n: 'flatroof', size: 5, f(u, v) { const a = fbm(u, v, 4, 1, 6), g = noise(u, v, 512, 2); const [e] = slabs(u, v, 5, 1.25, 2.5, true); const j = 1 - step(0.005, 0.02, e); const pud = step(0.58, 0.72, fbm(u, v, 3, 44, 4)); const m = 0.6 + 0.18 * a + 0.07 * g - 0.12 * j - 0.16 * pud; return [[m, m * 0.985, m * 0.95], 0.9 - 0.2 * pud, g * 0.001 - pud * 0.003]; } },
  { n: 'peranakan', size: 1.6, f(u, v) { // carreaux de ciment des « five-foot ways »
    const x = u * 8, y = v * 8, cx = Math.floor(x), cy = Math.floor(y); let fx = x - cx - 0.5, fy = y - cy - 0.5; const e = 0.5 - Math.max(Math.abs(fx), Math.abs(fy)); const j = 1 - step(0.004, 0.018, e); const r = Math.hypot(fx, fy), a = Math.atan2(fy, fx); const pet = Math.abs(Math.cos(a * 4)) * 0.13 + 0.2, star = Math.abs(Math.cos(a * 2)) * 0.12 + 0.1; const cr = Math.hypot(0.5 - Math.abs(fx), 0.5 - Math.abs(fy));
    const cream = hx('#d9cdb4'), blue = hx('#4e6f7e'), red = hx('#a2513e'), gold = hx('#c39a4e'); let c = cream; if (cr < 0.3) c = blue; if (cr < 0.2) c = cream; if (cr < 0.12) c = red; if (r < pet) c = red; if (r < star + 0.03) c = cream; if (r < 0.1) c = gold; const w = fbm(u, v, 5, 4, 5), t = h2(cx, cy, 3); c = mix(mul(c, 0.84 + 0.16 * w + 0.07 * t), hx('#8b8377'), 0.1 + 0.2 * step(0.5, 0.8, w)); return [mul(c, 1 - 0.45 * j), 0.5 + 0.25 * w, -j * 0.0015]; } },
  { n: 'brick', size: 1.92, f(u, v) { const [e, id] = slabs(u, v, 1.92, 0.24, 0.08, true); const t = h2(id, 1, 7), a = fbm(u, v, 6, 8, 5); const j = 1 - step(0.004, 0.009, e); const c = mix(mix(hx('#8f4a34'), hx('#b8714e'), t), hx('#b8ab98'), j * 0.85); return [mul(c, 0.82 + 0.26 * a), 0.9, -j * 0.006 + t * 0.001 + a * 0.001]; } },
];

for (const L of LAYERS) {
  if (only && only !== L.n) continue;
  const H = new Float32Array(N * N), A = Buffer.alloc(N * N * 4), B = Buffer.alloc(N * N * 4); let lo = 1e9, hi = -1e9;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [c, r, h] = L.f((i + 0.5) / N, (j + 0.5) / N); const k = j * N + i; H[k] = h; if (h < lo) lo = h; if (h > hi) hi = h; for (let q = 0; q < 3; q++) A[k * 4 + q] = Math.round(sat(c[q]) * 255); A[k * 4 + 3] = Math.round(sat(r) * 255); }
  const px = L.size / N; const at = (i, j) => H[mod(j, N) * N + mod(i, N)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * px), dy = (at(i, j + 1) - at(i, j - 1)) / (2 * px); const l = Math.hypot(dx, dy, 1); const k = (j * N + i) * 4;
    const avg = (at(i + 3, j) + at(i - 3, j) + at(i, j + 3) + at(i, j - 3) + at(i + 8, j) + at(i - 8, j) + at(i, j + 8) + at(i, j - 8)) / 8; const ao = 1 - sat((avg - at(i, j)) / ((hi - lo) || 1)) * 0.9;
    B[k] = Math.round((-dx / l * 0.5 + 0.5) * 255); B[k + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255); B[k + 2] = Math.round(((at(i, j) - lo) / ((hi - lo) || 1)) * 255); B[k + 3] = Math.round(ao * 255);
  }
  await sharp(A, { raw: { width: N, height: N, channels: 4 } }).webp({ quality: 90, alphaQuality: 90, exact: true }).toFile(path.join(OUT, `${L.n}_a.webp`));
  await sharp(B, { raw: { width: N, height: N, channels: 4 } }).webp({ quality: 92, alphaQuality: 90, exact: true }).toFile(path.join(OUT, `${L.n}_n.webp`));
  console.log(L.n);
}
await writeFile(path.join(OUT, 'layers.json'), JSON.stringify(LAYERS.map((l) => [l.n, l.size])));

// ── Atlas végétal : grappes de feuilles dessinées en vecteurs ──
if (!only || only === 'leaves') {
  let seed = 1; const R = (a = 1, b) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; const v = seed / 4294967296; return b === undefined ? v * a : a + v * (b - a); };
  const leaf = (x, y, a, l, w, col, rib) => { const p = (u, v) => `${(x + Math.cos(a) * u - Math.sin(a) * v).toFixed(1)} ${(y + Math.sin(a) * u + Math.cos(a) * v).toFixed(1)}`; return `<path d="M${p(0, 0)}C${p(l * 0.25, w)} ${p(l * 0.7, w * 0.9)} ${p(l, 0)}C${p(l * 0.7, -w * 0.9)} ${p(l * 0.25, -w)} ${p(0, 0)}Z" fill="${col}"/>${rib ? `<path d="M${p(0, 0)}L${p(l * 0.92, 0)}" stroke="${rib}" stroke-width="${Math.max(0.8, w * 0.12).toFixed(1)}"/>` : ''}`; };
  const hsl = (h, s, l) => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
  const S = 1024; const cells = [];
  const cluster = (n, l, w, hue, compound) => { let s = ''; const items = []; for (let b = 0; b < n; b++) { const r = Math.pow(R(), 0.8) * S * 0.37, t = R(6.283); items.push([S / 2 + Math.cos(t) * r, S / 2 + Math.sin(t) * r, t + R(-0.9, 0.9), b / n]); } for (const [x, y, a, d] of items) { const lum = 13 + d * 24 + R(-3, 4); if (compound) { const L = l * R(0.8, 1.2); s += `<path d="M${x} ${y}l${(Math.cos(a) * L).toFixed(1)} ${(Math.sin(a) * L).toFixed(1)}" stroke="${hsl(hue + 20, 30, lum * 0.7)}" stroke-width="2.5"/>`; for (let k = 1; k <= 9; k++) for (const g of [-1, 1]) { const u = (k / 9.5) * L; s += leaf(x + Math.cos(a) * u, y + Math.sin(a) * u, a + g * 1.15, l * 0.27 * (1 - 0.3 * Math.abs(k / 9 - 0.5)), w, hsl(hue + R(-7, 7), 45 + R(12), lum + R(-3, 5)), null); } } else for (let k = 0; k < 5; k++) s += leaf(x, y, a + (k - 2) * 0.62 + R(-0.2, 0.2), l * R(0.75, 1.15), w * R(0.85, 1.15), hsl(hue + R(-8, 8), 42 + R(16), lum + R(-3, 5)), hsl(hue - 6, 40, lum + 10)); } return s; };
  // Une carte couvre environ 2,4 m : 1 px = 2,3 mm. Rameaux ramifiés, feuilles de 8 à 15 cm, sombres au fond et claires devant.
  const spray = (n, l, w, hue, sat, fern) => { let s = ''; for (let i = 0; i < n; i++) {
    const d = i / n, r = Math.min(S * 0.455, S * 0.205 * Math.sqrt(-2 * Math.log(1 - R() * 0.985))), t = R(6.283), x = S / 2 + Math.cos(t) * r, y = S / 2 + Math.sin(t) * r, a = t + R(-1.1, 1.1), lum = 7 + d * 21 + R(-2, 4), old = R() < 0.03; const h = old ? 56 : hue + R(-9, 7), L = fern ? l * R(3.6, 5.2) : l * R(1.6, 2.6);
    s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(a) * L).toFixed(1)} ${(Math.sin(a) * L).toFixed(1)}" stroke="${hsl(42, 22, lum * 0.8)}" stroke-width="${fern ? 2 : 3}"/>`; const m = fern ? 13 : 4;
    for (let k = 1; k <= m; k++) for (const g of [-1, 1]) { const u = (k / (m + 0.4)) * L; s += leaf(x + Math.cos(a) * u, y + Math.sin(a) * u, a + g * (fern ? 1.2 : R(0.55, 1.05)), l * R(0.8, 1.15) * (fern ? 1 - 0.45 * Math.abs((k / m) * 2 - 1) : 1), w * R(0.85, 1.15), hsl(h + R(-5, 5), sat + R(-6, 7), Math.max(5, lum + R(-3, 5) + g * 1.5)), fern ? null : hsl(h - 8, sat - 6, lum + 7)); } if (!fern) s += leaf(x + Math.cos(a) * L, y + Math.sin(a) * L, a, l * 1.1, w, hsl(h, sat, lum + 3), hsl(h - 8, sat - 6, lum + 8)); } return s; };
  cells.push(spray(600, 27, 6, 80, 38, true));      // 0 parasol (folioles fines)
  cells.push(spray(500, 46, 12, 88, 36, false));    // 1 feuillu
  cells.push(spray(470, 58, 9, 92, 34, false));     // 2 élancé, feuilles étroites
  { let s = ''; for (let i = 0; i < 95; i++) { const u = i / 95, x = 40 + u * (S - 90), y = S / 2 + Math.sin(u * 2.2) * 26; const l = (Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.13)) * 0.9 + 0.1) * S * 0.42; for (const g of [-1, 1]) s += leaf(x, y, g * (1.12 - u * 0.75) + R(-0.05, 0.05), l * R(0.9, 1.06), 7.5, hsl(82 + R(-8, 10), 34, 16 + R(15)), null); } s += `<path d="M10 ${S / 2}Q${S / 2} ${S / 2 + 56} ${S - 40} ${S / 2 + 20}" fill="none" stroke="hsl(72 35% 36%)" stroke-width="12"/>`; cells.push(s); } // 3 palme
  cells.push(spray(700, 36, 10, 90, 40, false));   // 4 haie
  { let s = spray(300, 46, 12, 94, 34, false); for (let i = 0; i < 260; i++) { const r = Math.sqrt(R()) * S * 0.4, t = R(6.28), x = S / 2 + Math.cos(t) * r, y = S / 2 + Math.sin(t) * r; for (let k = 0; k < 3; k++) s += leaf(x, y, k * 2.09 + t, 25, 11, hsl(322 + R(-10, 12), 62, 42 + R(18)), 'hsl(320 45% 66%)'); } cells.push(s); } // 5 bougainvillier
  { let s = ''; for (let i = 0; i < 260; i++) { const x = R(60, S - 60), h = R(0.35, 0.95) * S * (1 - Math.abs(x / S - 0.5) * 0.9), b = R(-120, 120), w = R(5, 10); s += `<path d="M${x - w} ${S}Q${x} ${S - h * 0.6} ${x + b} ${S - h}Q${x + w * 0.6} ${S - h * 0.5} ${x + w} ${S}Z" fill="${hsl(76 + R(-12, 14), 34 + R(10), 14 + (i / 260) * 20)}"/>`; } cells.push(s); } // 6 herbe
  { let s = ''; for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + R(-1.15, 1.15), l = R(0.5, 0.92) * S; s += leaf(S / 2 + R(-40, 40), S - 6, a, l, R(42, 70), hsl(92 + R(-8, 10), 40, 13 + (i / 26) * 18), hsl(78, 36, 38)); } cells.push(s); } // 7 grandes feuilles (héliconias, bananiers)
  const comp = []; for (let i = 0; i < 8; i++) { const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${cells[i]}</svg>`)).resize(512, 512).png().toBuffer(); comp.push({ input: png, left: (i % 4) * 512, top: Math.floor(i / 4) * 512 }); }
  const { data, info } = await sharp({ create: { width: 2048, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(comp).raw().toBuffer({ resolveWithObject: true });
  // Les couleurs débordent sous le masque : pas de liseré sombre au bord des feuilles quand la texture est réduite.
  const w = info.width, h = info.height; const src = Buffer.from(data); const mean = Array.from({ length: 8 }, () => [0, 0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (src[k + 3] > 128) { const m = mean[Math.floor(y / 512) * 4 + Math.floor(x / 512)]; m[0] += src[k]; m[1] += src[k + 1]; m[2] += src[k + 2]; m[3]++; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; const a = src[k + 3] / 255; const m = mean[Math.floor(y / 512) * 4 + Math.floor(x / 512)]; for (let q = 0; q < 3; q++) data[k + q] = Math.round(src[k + q] * a + (m[q] / m[3]) * (1 - a)); }
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 90, alphaQuality: 95, exact: true }).toFile(path.join(OUT, 'leaves.webp'));
  console.log('leaves');
}
// Planche de contrôle
const th = []; for (let i = 0; i < LAYERS.length; i++) th.push({ input: await sharp(path.join(OUT, `${LAYERS[i].n}_a.webp`)).removeAlpha().resize(400, 400).toBuffer(), left: (i % 6) * 405, top: Math.floor(i / 6) * 405 });
th.push({ input: await sharp(path.join(OUT, 'leaves.webp')).resize(1620, 810).toBuffer(), left: 0, top: 1215 });
await sharp({ create: { width: 2430, height: 2025, channels: 3, background: '#789' } }).composite(th).jpeg().toFile(path.join(OUT, '../../sheet.jpg'));
