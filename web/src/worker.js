// Fil de calcul : télécharge une cellule, fabrique sol, bâtiments simples et mobilier ; puis, sur demande, un quart de cellule détaillé.
import { decodePack } from './pack.js';
import { Mesh, buffersOf } from './mesh.js';
import { tame, building, parse, inPoly } from './buildings.js';
import { ground, structures, props } from './ground.js';
import { hash, KIND, PROP } from './shared.js';
import { M } from './mats.js';
import { Street } from './street.js';
import { MARKS, landmark, replaced } from './landmarks.js';
import { skinOf } from './towers.js';
import { adapt } from './quarters.js';
import { relief } from './relief.js';

let names = [''], base = ''; const cache = new Map();
const quadOf = (b) => { let x = 0, z = 0; for (const p of b.p) { x += p[0]; z += p[1]; } return (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0); };

async function load(key) {
  if (cache.has(key)) return cache.get(key);
  const res = await fetch(`${base}world/c_${key}.bin`); if (!res.ok) throw new Error(`cellule ${key} : ${res.status}`);
  const c = decodePack(await res.arrayBuffer()); c.b = c.meta.blds.map((r) => { const b = parse(r, names); b.q = quadOf(b); if (b.k === KIND.hdb) b.no = b.name; let sx = 0, sz = 0; for (const q of b.p) { sx += q[0] / b.p.length; sz += q[1] / b.p.length; } const e = (c.meta.cx + 0.5) * 256 + sx, n = (c.meta.cy + 0.5) * 256 - sz; b.e = e; b.n = n; adapt(b); b.gone = replaced(b.id, e, n); b.skin = skinOf(b.id, e, n); return b; });
  c.marks = MARKS.filter((k) => k.cx === c.meta.cx && k.cy === c.meta.cy).map((k) => ({ k, ox: (k.cx + 0.5) * 256, on: (k.cy + 0.5) * 256, q: (k.at[0] > (k.cx + 0.5) * 256 ? 1 : 0) + (k.at[1] < (k.cy + 0.5) * 256 ? 2 : 0) }));
  // Commerces réels rattachés à leur bâtiment, dans l'ordre de la façade
  for (const [n, x, y, kd, s, lv] of c.meta.poi) { if (lv > 1) continue; const px = x / 100, pz = -y / 100; const b = c.b.find((q) => q.k !== KIND.roof && inPoly(px, pz, q.p)); if (b) { (b.shops ??= []).push({ n: names[n], k: kd ?? '' }); if (/food_court|marketplace/.test(kd) && b.h < 24 && b.mh < 1 && (b.k === KIND.low || b.k === KIND.mall || b.k === KIND.office || b.k === KIND.industrial)) b.hawker = true; } void s; }
  for (const b of c.b) { if (/hawker|food cent|market/i.test(b.name) && b.h < 24 && b.mh < 1 && b.k !== KIND.roof) b.hawker = true; if (b.hawker) { if (b.k === KIND.industrial) b.k = KIND.low; if (b.lv <= 1 && b.h > 8) b.h = 7.4; b.stalls = b.shops?.filter((q) => /restaurant|fast_food|cafe/.test(q.k)).map((q) => q.n); if (!b.stalls?.length) b.stalls = null; } }
  cache.set(key, c); return c;
}

/** nature du sol au mètre près (roulage, sons, eau, trottoirs) */
function surfOf(c) {
  if (c.surf) return c.surf;
  const surf = new Uint8Array(65536).fill(13), X = c.xy; for (let i = 0; i < c.idx.length; i += 3) { const a = c.idx[i], b = c.idx[i + 1], d = c.idx[i + 2], k = c.ly[a]; const ax = X[a * 2] / 100 + 128, ay = X[a * 2 + 1] / 100 + 128, bx = X[b * 2] / 100 + 128, by = X[b * 2 + 1] / 100 + 128, dx = X[d * 2] / 100 + 128, dy = X[d * 2 + 1] / 100 + 128; const den = (by - dy) * (ax - dx) + (dx - bx) * (ay - dy); if (Math.abs(den) < 1e-6) continue; for (let y = Math.max(0, Math.floor(Math.min(ay, by, dy))); y <= Math.min(255, Math.max(ay, by, dy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, dx))); x <= Math.min(255, Math.max(ax, bx, dx)); x++) { const u = ((by - dy) * (x + 0.5 - dx) + (dx - bx) * (y + 0.5 - dy)) / den, v = ((dy - ay) * (x + 0.5 - dx) + (ax - dx) * (y + 0.5 - dy)) / den; if (u >= 0 && v >= 0 && u + v <= 1) surf[y * 256 + x] = k; } }
  return (c.surf = surf);
}
/** couleur moyenne des murs d'un bâtiment qui vient d'être maillé */
function tintOf(m, q) {
  let r = 0, g = 0, b = 0, w = 0; for (let i = q; i < m.n; i++) { if (Math.abs(m.nor[i * 4 + 1]) > 60) continue; const id = m.mat[i * 4], k = id === M.curtain ? 0.72 : id === M.facade || id < 18 || id === M.paint ? 1 : 0; if (!k) continue; r += m.col[i * 4] * k; g += m.col[i * 4 + 1] * k; b += m.col[i * 4 + 2] * k; w++; }
  return w ? [r / w * 0.94, g / w * 0.94, b / w * 0.94] : null;
}
function baseOf(c) {
  const surf = surfOf(c).slice();
  c.onRoad = (x, z) => { const i = Math.floor(x + 128), j = Math.floor(-z + 128); return i >= 0 && j >= 0 && i < 256 && j < 256 && surf[j * 256 + i] <= 1; };
  const { m: g, water } = ground(c); const st = new Mesh(8192), lamps = []; structures(c, st); props(c, st, lamps);
  const lod1 = [0, 1, 2, 3].map(() => new Mesh(1024)); const foot = [];
  for (const g of c.marks) landmark(lod1[g.q], g.k, g.ox, g.on, 1);
  const tints = new Map(); for (const b of c.b) { const L = lod1[b.q], q0 = L.n; if (!b.gone) building(L, b, 1, null); tints.set(b, tintOf(L, q0)); if (b.mh < 2.4 && b.k !== KIND.roof) foot.push([b.h, b.p.flat()]); }
  const sig = []; for (let i = 0; i < c.pr.length; i += 5) if (c.pr[i] === PROP.signal && c.pr[i + 4] !== 1) { const x = c.pr[i + 1] / 100, z = -c.pr[i + 2] / 100, a = c.pr[i + 3] / 1000; sig.push([x + (c.meta.cx + 0.5) * 256, z - (c.meta.cy + 0.5) * 256, a, Math.floor(hash(Math.round(x / 40) * 7 + Math.round(z / 40)) * 255), Math.abs(Math.cos(a)) > 0.7 ? 0 : 128]); }
  const rel = relief(c, surf, tints); const spots = waiting(c); const out = { relief: rel, spots, sig, surf, ground: g.finish(), water, props: st.finish(), lod1: lod1.map((m) => m.finish()), lamps: Float32Array.from(lamps), trees: Int16Array.from(c.tr), parked: Int16Array.from(c.pk), foot, edges: c.meta.edges, urban: c.meta.urban, poi: c.meta.poi.filter((p) => p[4] || /restaurant|cafe|food|attraction|museum|place_of_worship|station|subway/.test(p[3])).slice(0, 80) };
  return [out, [rel.h.buffer, rel.c.buffer, surf.buffer, spots.buffer, ...buffersOf(out.ground), ...buffersOf(out.props), ...out.lod1.flatMap(buffersOf), out.lamps.buffer, out.trees.buffer, out.parked.buffer, ...(water ? [water.pos.buffer, water.idx.buffer] : [])]];
}

// Enseignes : un atlas par quart de cellule
const FONTS = ['700 44px "Segoe UI", sans-serif', '800 42px "Trebuchet MS", sans-serif', '700 44px Georgia, serif', '900 42px "Arial Black", sans-serif', '700 42px "Microsoft YaHei", "Segoe UI", sans-serif'];
const BG = [['#b3261e', '#fff6e0'], ['#f3efe4', '#23292c'], ['#1f4d3f', '#f4e6b8'], ['#e0b02c', '#3a1c10'], ['#22415e', '#ffffff'], ['#2b2b2c', '#f3d9a2'], ['#ffffff', '#b3261e'], ['#7a2f3a', '#f5e9d8']];
/** gens aux arrêts de bus et sur les bancs */
function waiting(c) {
  const o = []; for (let i = 0; i < c.pr.length; i += 5) { const k = c.pr[i], x = c.pr[i + 1] / 100, z = -c.pr[i + 2] / 100, a = c.pr[i + 3] / 1000; if (k !== PROP.busstop && k !== PROP.bench) continue; const ca = Math.cos(a), sa = -Math.sin(a), P = (f, r) => [x + ca * f - sa * r, z + sa * f + ca * r]; const h = (n) => hash(Math.round(x * 7) + Math.round(z * 13) + n * 31);
    if (k === PROP.bench) { if (c.onRoad?.(x, z)) continue; for (const r of [-0.45, 0.4]) if (h(r > 0 ? 1 : 2) < 0.42) { const p = P(0.02, r); o.push(p[0], 0.1, p[1], a, h(3 + r) < 0.5 ? 1 : 3, -1, h(4 + r), 0); if (o.at(-4) === 3) o[o.length - 4] = 1; } }
    else { for (let j = 0; j < 4; j++) if (h(10 + j) < 0.6) { const p = P(-0.42, -1.6 + j * 1.05); o.push(p[0], 0.1, p[1], a, 1, -1, h(20 + j), 0); } for (let j = 0; j < 4; j++) if (h(30 + j) < 0.45) { const p = P(0.75 + h(40 + j) * 0.5, -2.8 + j * 1.8); o.push(p[0], 0.14, p[1], a + (h(50 + j) - 0.5) * 1.6, h(60 + j) < 0.55 ? 3 : 6, -1, h(70 + j), 0); } } }
  return Float32Array.from(o);
}
/** pixels bruts suivis de tous leurs niveaux de détail (moyenne 2 × 2 pondérée par l'opacité) */
function levels(a, w, h) {
  const T = []; let n = 0; for (let x = w, y = h; ; x = Math.max(1, x >> 1), y = Math.max(1, y >> 1)) { T.push([x, y, n]); n += x * y * 4; if (x === 1 && y === 1) break; } const o = new Uint8Array(n); o.set(a);
  for (let l = 1; l < T.length; l++) { const [pw, ph, po] = T[l - 1], [cw, ch, co] = T[l]; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const x0 = Math.min(pw - 1, x * 2), x1 = Math.min(pw - 1, x * 2 + 1), y0 = Math.min(ph - 1, y * 2), y1 = Math.min(ph - 1, y * 2 + 1); const i = [po + (y0 * pw + x0) * 4, po + (y0 * pw + x1) * 4, po + (y1 * pw + x0) * 4, po + (y1 * pw + x1) * 4]; const A = o[i[0] + 3] + o[i[1] + 3] + o[i[2] + 3] + o[i[3] + 3], k = co + (y * cw + x) * 4; if (A) for (let c = 0; c < 3; c++) o[k + c] = (o[i[0] + c] * o[i[0] + 3] + o[i[1] + c] * o[i[1] + 3] + o[i[2] + c] * o[i[2] + 3] + o[i[3] + c] * o[i[3] + 3]) / A; o[k + 3] = A / 4; } }
  return o;
}
function detailOf(c, q) {
  surfOf(c); const street = new Street(null, (x, z) => { const i = Math.floor(x + 128), j = Math.floor(-z + 128); if (i < 0 || j < 0 || i > 255 || j > 255) return false; const k = c.surf[j * 256 + i]; return k === 2 || k === 3 || k === 4 || k === 14; });
  const m = (street.m = new Mesh(60000)), sg = new Mesh(256); const W = 1024, RH = 64, H = 2048; const cv = new OffscreenCanvas(W, H), x = cv.getContext('2d', { willReadFrequently: true }); let cx = 0, cy = 0, used = false; x.textBaseline = 'middle'; x.textAlign = 'center';
  const signs = (w, u0, u1, v0, v1, d, text, kind, seed) => {
    const wd = u1 - u0, ht = v1 - v0; if (wd < 0.4 || ht < 0.15) return; if (!text) { if (kind === 0) w.block(m, u0, u1, v0, v1, d < 0 ? d - 0.05 : 0, d, 0xd8d2c6, M.paint, 170); return; }
    const pw = Math.min(W, Math.max(96, Math.round((RH * wd) / ht))); if (cx + pw > W) { cx = 0; cy += RH; } if (cy + RH > H) return; used = true;
    const [bg, fg] = BG[seed % BG.length]; x.save(); x.beginPath(); x.rect(cx, cy, pw, RH); x.clip(); if (kind === 0) { x.fillStyle = bg; x.fillRect(cx, cy, pw, RH); x.fillStyle = fg; x.fillRect(cx, cy + RH - 5, pw, 2); } x.font = FONTS[(seed >> 3) % FONTS.length]; x.fillStyle = kind === 0 ? fg : kind === 1 ? '#f4f1e8' : '#5a4a42'; if (kind === 2) x.font = '800 60px "Segoe UI", sans-serif'; const tw = x.measureText(text).width, k = Math.min(1, (pw - 14) / tw); x.translate(cx + pw / 2, cy + RH / 2 + 2); x.scale(k, 1); if (kind === 1) { x.lineWidth = 7; x.strokeStyle = '#2f3436'; x.strokeText(text, 0, 0); } x.fillText(text, 0, 0); x.restore();
    if (kind === 0) w.block(m, u0, u1, v0, v1, d < 0 ? d - 0.05 : 0, d, 0x6a6a68, M.paint, 170); w.face(sg, u0, u1, v0, v1, d + 0.012, 0xffffff, M.shopfront, kind, seed, 0, [cx / W, (cy + RH - 1) / 256, (cx + pw) / W, (cy + 1) / 256]); cx += pw + 2;
  };
  for (const g of c.marks) if (g.q === q) landmark(m, g.k, g.ox, g.on, 0); for (const b of c.b) if (b.q === q && !b.gone) building(m, b, 0, signs, street);
  const sheets = []; if (used) for (let y = 0; y <= cy; y += 256) sheets.push(levels(x.getImageData(0, y, W, 256).data, W, 256));
  const out = { mesh: m.finish(), signs: sg.finish(), sheets, spots: Float32Array.from(street.out) };
  return [out, [out.spots.buffer, ...buffersOf(out.mesh), ...buffersOf(out.signs), ...sheets.map((s) => s.buffer)]];
}

// Ville lointaine : une maille par tuile de 1 km, chaque bâtiment porte le numéro de sa cellule pour s'effacer quand elle est chargée.
let far = null;
async function farTile(i, min) {
  far ??= fetch(`${base}world/far.bin`).then((r) => r.arrayBuffer()).then(decodePack); const f = await far; const [tx, ty] = f.meta.tiles[i], me = f[`m${i}`], vt = f[`v${i}`]; const m = new Mesh(16384); let o = 0; const cells = [];
  const rgb = (v) => (v ? tame((((v >> 11) * 255 / 31) << 16) | ((((v >> 5) & 63) * 255 / 63) << 8) | (((v & 31) * 255) / 31)) : null);
  for (let k = 0; k < me.length; k += 10) {
    const n = me[k + 1], pts = []; let sx = 0, sy = 0; for (let j = 0; j < n; j++) { const x = vt[o + j * 2] / 10, y = vt[o + j * 2 + 1] / 10; pts.push([x, -y]); sx += x; sy += y; } o += n * 2; if (me[k + 4] / 10 < min || replaced(me[k + 7], (tx + 0.5) * 1024 + sx / n, (ty + 0.5) * 1024 + sy / n, true)) continue; const b = { id: me[k + 7], k: me[k], lv: me[k + 2], rs: me[k + 3] === 6 ? 0 : me[k + 3], h: me[k + 4] / 10, mh: me[k + 5] / 10, rh: 0, col: rgb(me[k + 6]), rc: rgb(me[k + 8]), name: '', nm: me[k + 9], fr: 1, p: pts, nb: null, holes: [] };
    b.far = true; b.e = (tx + 0.5) * 1024 + sx / n; b.n = (ty + 0.5) * 1024 + sy / n; adapt(b); b.skin = skinOf(b.id, b.e, b.n, true); const s = m.n; building(m, b, 1, null); const cell = Math.max(0, Math.min(3, Math.floor((sx / n + 512) / 256))) + 4 * Math.max(0, Math.min(3, Math.floor((sy / n + 512) / 256))); cells.push(s, m.n, cell);
  }
  for (const k of MARKS) if (Math.floor(k.at[0] / 1024) === tx && Math.floor(k.at[1] / 1024) === ty) { const s = m.n; landmark(m, k, (tx + 0.5) * 1024, (ty + 0.5) * 1024, 1); cells.push(s, m.n, (k.cx - tx * 4) + 4 * (k.cy - ty * 4)); }
  const g = m.finish(); if (!g) return [{ tx, ty, mesh: null }, []]; for (let k = 0; k < cells.length; k += 3) for (let v = cells[k]; v < cells[k + 1]; v++) g.col[v * 4 + 3] = cells[k + 2];
  return [{ tx, ty, mesh: g }, buffersOf(g)];
}

self.onmessage = async ({ data }) => {
  const { id, type } = data, t0 = performance.now(); try {
    let r; if (type === 'init') { names = data.names; base = data.base; return; } if (type === 'drop') { cache.delete(data.key); return; }
    let t1 = t0; if (type === 'base' || type === 'detail') { const c = await load(data.key); t1 = performance.now(); r = type === 'base' ? baseOf(c) : detailOf(c, data.q); } else if (type === 'farCount') { far ??= fetch(`${base}world/far.bin`).then((q) => q.arrayBuffer()).then(decodePack); r = [(await far).meta.tiles, []]; } else if (type === 'far') r = await farTile(data.i, data.min);
    self.postMessage({ id, ok: r[0], t: [t1 - t0, performance.now() - t1] }, r[1]);
  } catch (e) { self.postMessage({ id, err: String(e?.stack ?? e) }); }
};
void hash;
