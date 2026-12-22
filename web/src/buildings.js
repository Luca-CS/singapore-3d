// Bâtiments : même tracé en version détaillée (vraies ouvertures) et simple (façade dessinée par le shader).
import earcut from 'earcut';
import { Mesh, Wall } from './mesh.js';
import { M, STYLES } from './mats.js';
import { KIND, hash } from './shared.js';
import { FOODY, shopAt } from './street.js';
import { skinned } from './towers.js';

const pick = (a, h) => a[Math.min(a.length - 1, Math.floor(h * a.length))];
const PAL = {
  shop: [0xf1e3c4, 0xe9c9a0, 0xd9e2d0, 0xbcd3cf, 0xe8b8a0, 0xf4efe2, 0xc9d8e2, 0xe6d48f, 0xd99f86, 0xa9c2b0, 0xf0d9d0, 0xe8e4da, 0xd7b98c, 0x9fb7c6, 0xcf8f7a, 0xf6e9b8],
  trim: [0xf7f3e8, 0xf7f3e8, 0xefe6d2, 0xffffff],
  shutter: [0x3f6b5c, 0x2f5068, 0x7a3b2c, 0x5b7f86, 0x8a6a3a, 0x4a5a46, 0x9a4b38, 0xe9e2d0, 0x355f73, 0x6d8f7a],
  hdb: [0xeeeae0, 0xe9e4d8, 0xf2efe8, 0xe3ded2, 0xdfe3e2],
  accent: [0xc8674a, 0x5f8fb0, 0x7da072, 0xd9a648, 0x8a6f9e, 0x4f8d8a, 0xb95560, 0xcf8a52],
  condo: [0xefece4, 0xe2ddd2, 0xd6d2ca, 0xcbbfae, 0xf4f2ee, 0xb9b3aa],
  office: [0xcfcac0, 0xb8b2a8, 0xddd8ce, 0xa8a49c, 0xc9b9a2, 0x9c8f82, 0xe4e0d8],
  glass: [0x6f8c9c, 0x5f7f8a, 0x7d94a4, 0x4f6a78, 0x8aa0a4, 0x5a7280, 0x6d8a88, 0x93a6b2],
  mall: [0xe2ded6, 0xc9c4bc, 0xb4a898, 0xd8d0c2, 0x9fa3a6], house: [0xf3ede0, 0xe8dcc6, 0xf6f3ec, 0xdccdb2, 0xe6e6e0, 0xd8c3a4],
  ind: [0xc9cfd2, 0xb6c0c4, 0xd8d4c8, 0x9fb0b8, 0xbfb8aa], low: [0xe9e2d4, 0xdcd3c2, 0xefebe2, 0xcfc6b6, 0xe2d6bf],
};
const ROOFC = { tile: [0xffffff, 0xf2dccb, 0xd9c2b4, 0xe8b9a2], flat: [0xcfcac2, 0xb8b4ac, 0xc2beb6, 0xd9d5cc] };
const lum = (c, k) => { const f = (s) => Math.max(0, Math.min(255, Math.round(((c >> s) & 255) * k))); return (f(16) << 16) | (f(8) << 8) | f(0); };
const mixc = (a, b, t) => { const f = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return (f(16) << 16) | (f(8) << 8) | f(0); };

/** couleurs saisies trop vives (rouge pur, bleu pur) ramenées à une peinture plausible */
export const tame = (c) => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0; if (s < 0.5) return c; const l = r * 0.3 + g * 0.59 + b * 0.11, k = 0.5 / s + 0.12, v = mx > 200 ? 0.84 : 1; const f = (x) => Math.max(0, Math.min(255, Math.round((l + (x - l) * k) * v))); return (f(r) << 16) | (f(g) << 8) | f(b); };
export function parse(rec, names) {
  let [id, k, h, mh, lv, rs, rh, col, rc, nm, fr, pts, nb, holes] = rec; const p = [];
  for (let i = 0; i < pts.length; i += 2) p.push([pts[i] / 100, -pts[i + 1] / 100]);
  const hs = (holes ?? []).map((r) => { const q = []; for (let i = 0; i < r.length; i += 2) q.push([r[i] / 100, -r[i + 1] / 100]); return q; });
  if (lv > 1 && h - mh < lv * 210 && h < 1000) h = mh + lv * 330; // hauteur saisie incohérente avec le nombre d'étages
  return { id, k, h: h / 100, mh: mh / 100, lv, rs, rh: rh / 100, col: col ? tame(col - 1) : null, rc: rc ? tame(rc - 1) : null, name: names?.[nm] ?? '', nm, fr, p, nb: nb || null, holes: hs };
}

// ── Toits ──
const clipHalf = (poly, a, b, c) => { const out = []; const f = (q) => a * q[0] + b * q[1] - c; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q); if (fp >= 0) out.push(p); if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } } return out; };
function flatCap(m, p, holes, y, c, mt, s, r, up = 1) {
  const flat = p.flat(), hi = []; for (const h of holes ?? []) { hi.push(flat.length / 2); flat.push(...h.flat()); }
  const t = earcut(flat, hi); const n = flat.length / 2; m.grow(n, t.length); const q = m.n;
  for (let i = 0; i < n; i++) m.v(flat[i * 2], y, flat[i * 2 + 1], 0, up, 0, flat[i * 2], flat[i * 2 + 1], c, mt, s, r);
  for (let i = 0; i < t.length; i += 3) { const [a, b, d] = [t[i], t[i + 1], t[i + 2]]; const cr = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]); if (cr * up > 0) m.tri(q + a, q + b, q + d); else m.tri(q + a, q + d, q + b); }
}
/** Toit à pans : dirs = repère (axe long, axe court) ; hip = croupes. Renvoie la fonction hauteur. */
function pitched(m, p, y, axis, rise, hip, c, mt, s, r, over) {
  const [ux, uz] = axis, vx = -uz, vz = ux; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (const [x, z] of p) { const a = x * ux + z * uz, b = x * vx + z * vz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  const bm = (b0 + b1) / 2, hw = (b1 - b0) / 2, sl = rise / hw; const inset = hip ? Math.min(hw, (a1 - a0) / 2) : 0; const hs = hip ? rise / Math.max(0.1, inset) : 0;
  let q = p; if (over) { q = offsetPoly(p, over); }
  const H = (x, z) => { const a = x * ux + z * uz, b = x * vx + z * vz; let h = rise - Math.abs(b - bm) * sl; if (hip) h = Math.min(h, (a - a0) * hs, (a1 - a) * hs); return y + h; };
  const plane = (reg, gx, gz, uvf) => { // gx, gz : pente (dérivée de la hauteur)
    if (reg.length < 3) return; const t = earcut(reg.flat()); const l = Math.hypot(gx, gz, 1); m.grow(reg.length, t.length); const o = m.n;
    for (const [x, z] of reg) { const [u, v] = uvf(x, z); m.v(x, H(x, z), z, -gx / l, 1 / l, -gz / l, u, v, c, mt, s, r); }
    for (let i = 0; i < t.length; i += 3) { const [A, B, D] = [reg[t[i]], reg[t[i + 1]], reg[t[i + 2]]]; const cr = (B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]); if (cr > 0) m.tri(o + t[i], o + t[i + 1], o + t[i + 2]); else m.tri(o + t[i], o + t[i + 2], o + t[i + 1]); }
  };
  const k = Math.hypot(1, sl), kh = Math.hypot(1, hs);
  for (const g of [1, -1]) { let reg = clipHalf(q, vx * g, vz * g, bm * g); if (hip) { // limites avec les croupes : rise - g(b-bm)·sl ≤ (a-a0)·hs et ≤ (a1-a)·hs
      reg = clipHalf(reg, ux * hs + g * vx * sl, uz * hs + g * vz * sl, rise + g * bm * sl + a0 * hs); reg = clipHalf(reg, -ux * hs + g * vx * sl, -uz * hs + g * vz * sl, rise + g * bm * sl - a1 * hs); }
    plane(reg, -g * sl * vx, -g * sl * vz, (x, z) => [(x * ux + z * uz) * g, (hw - Math.abs(x * vx + z * vz - bm)) * k]); }
  if (hip) for (const g of [1, -1]) { const ae = g > 0 ? a0 : a1; let reg = q; // (a-ae)·g·hs ≤ rise - |b-bm|·sl
    for (const w of [1, -1]) reg = clipHalf(reg, -g * ux * hs - w * vx * sl, -g * uz * hs - w * vz * sl, -(rise + g * ae * hs + w * bm * sl)); plane(reg, g * hs * ux, g * hs * uz, (x, z) => [x * vx + z * vz, (x * ux + z * uz - ae) * g * kh]); }
  return { H, ridge: [a0, a1, bm, y + rise, ux, uz, vx, vz], inset };
}
function offsetPoly(p, d) { const n = p.length, out = []; for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]; const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; const n1 = [-(b[1] - a[1]) / l1, (b[0] - a[0]) / l1], n2 = [-(c[1] - b[1]) / l2, (c[0] - b[0]) / l2]; const k = 1 + n1[0] * n2[0] + n1[1] * n2[1]; const s = d / Math.max(0.35, k); out.push([b[0] + (n1[0] + n2[0]) * s, b[1] + (n1[1] + n2[1]) * s]); } return out; }
const longest = (p) => { let b = 0, d = [1, 0]; for (let i = 0; i < p.length; i++) { const a = p[i], c = p[(i + 1) % p.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l > b) { b = l; d = [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; } } return d; };
const inPoly = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/**
 * Construit un bâtiment dans m. lod 0 = détaillé, 1 = simple. signs(w, u0, u1, v0, v1, d, texte, teinte) reçoit les enseignes.
 */
export function building(m, b, lod, signs, street = null) {
  if (b.skin) return skinned(m, b, lod, b.skin);
  const tall = b.h > 40, sid = tall && b.nm ? (b.nm & 65535) * 131 : b.id % 60000; const S = (n) => hash(sid * 7 + n), seed = Math.floor(S(1) * 255); let k = b.k;
  if (tall && (k <= KIND.shophouse || k === KIND.house || k === KIND.colonial || k === KIND.temple || (b.nm && (k === KIND.glass || k === KIND.office)))) k = S(9) > 0.42 ? KIND.glass : KIND.office; // un immeuble en plusieurs volumes garde un seul style
  let st = STYLES[k] ?? STYLES[0], si = k;
  const top = b.h, base = b.mh > 1 ? b.mh : 0; const H = top - base; if (H < 0.8) return;
  const n = b.p.length; const walls = [];
  for (let i = 0; i < n; i++) { const a = b.p[i], c = b.p[(i + 1) % n]; const w = new Wall(a[0], a[1], c[0], c[1]); w.front = i < 30 && !!(b.fr & (1 << i)); w.nb = b.nb ? b.nb[i] / 10 : 0; if (w.nb && w.nb < top - 9 && k !== KIND.shophouse && k !== KIND.house) w.nb = 0; w.i = i; walls.push(w); }
  let area = 0; for (let i = 0, j = n - 1; i < n; j = i++) area += b.p[j][0] * b.p[i][1] - b.p[i][0] * b.p[j][1]; area = Math.abs(area / 2);
  const front = walls.reduce((q, w) => (w.front && (!q || w.len > q.len) ? w : q), null);

  if (k === KIND.roof) return canopy(m, b, walls, lod);

  // Palette
  let wall, trim, acc = pick(PAL.accent, S(3));
  if (k === KIND.shophouse) { wall = pick(PAL.shop, S(2)); trim = pick(PAL.trim, S(4)); } else if (k === KIND.hdb) { const blk = hash(Math.round(b.p[0][0] / 150) * 31 + Math.round(b.p[0][1] / 150) + (b.cell ?? 0)); wall = pick(PAL.hdb, S(2)); acc = pick(PAL.accent, blk); trim = 0xf4f1ea; } else { wall = pick(PAL[{ [KIND.condo]: 'condo', [KIND.office]: 'office', [KIND.glass]: 'glass', [KIND.mall]: 'mall', [KIND.house]: 'house', [KIND.industrial]: 'ind', [KIND.school]: 'hdb', [KIND.carpark]: 'hdb' }[k] ?? 'low'], S(2)); trim = 0xf4f1ea; }
  if (k === KIND.colonial) { wall = 0xf3eee2; trim = 0xffffff; } if (k === KIND.construction) wall = 0xb9b4ab;
  if (k === KIND.temple) { wall = S(5) < 0.5 ? 0xe9d9b8 : 0xf1ece0; acc = 0xb23a2a; }
  if (b.col !== null) wall = k === KIND.glass ? mixc(b.col, 0x5a7280, 0.35) : b.col;

  // Hauteur d'étage réelle
  const nf = Math.max(1, Math.min(90, b.lv || Math.round(H / st.fh))); const par = b.rs === 0 && k !== KIND.house && k !== KIND.shophouse ? Math.min(1.1, H * 0.12) : 0; const gh = base ? 0 : b.hawker && nf < 2 ? Math.min(5.6, H - par) : Math.min((H - par) / nf * 1.25, { [KIND.glass]: 7, [KIND.office]: 5.5, [KIND.mall]: 5.6, [KIND.shophouse]: 4.1 }[k] ?? 3.8);
  const fh = nf > 1 || base ? (H - par - gh) / (base ? nf : nf - 1) : H - par - gh || H; const yOf = (f) => (base ? base + f * fh : f === 0 ? 0 : gh + (f - 1) * fh);

  // Toit
  const flat = b.rs === 0 || b.rs === 6 || b.rs === 5 || area > 2600; let rf = null; const rise = b.rh || Math.min(6, Math.sqrt(area) * (k === KIND.shophouse ? 0.2 : 0.17) + 0.6);
  const rcol = b.rc ?? null;
  if (!flat) {
    const ax = k === KIND.shophouse && front ? [front.ux, front.uz] : longest(b.p); const hip = (b.rs === 2 || b.rs === 3) && k !== KIND.shophouse; const tile = !tall && b.rs !== 4 && k !== KIND.industrial && k !== KIND.glass && k !== KIND.mall && k !== KIND.office;
    rf = pitched(m, b.p, top - (b.rh ? b.rh : 0), ax, rise, hip, rcol ? (tall ? rcol : mixc(rcol, 0xffffff, 0.45)) : tile ? pick(ROOFC.tile, S(6)) : tall ? lum(wall, 0.9) : 0xffffff, tile ? M.rooftile : M.metal, 0, seed, hip ? 0.55 : k === KIND.shophouse ? 0 : 0.35);
    if (hip && lod === 0) flatCap(m, offsetPoly(b.p, 0.55), null, top - 0.02, 0xe9e4d8, M.paint, 220, seed, -1);
    if (k === KIND.shophouse && lod === 0) { const [a0, a1, bm, ry, ux, uz, vx, vz] = rf.ridge; const am = (a0 + a1) / 2; m.box(ux * am + vx * bm, uz * am + vz * bm, ry - 0.06, ry + 0.12, (a1 - a0) / 2, 0.14, Math.atan2(-uz, ux), 0xb98a6c, M.concrete, 0, seed); }
  } else { flatCap(m, b.p, b.holes, top - par, rcol ?? pick(ROOFC.flat, S(6)), M.flatroof, 0, seed); if (b.rs === 6) dome(m, b, top, rcol); }

  // Murs
  for (const w of walls) {
    if (w.len < 0.05) continue; const y1 = rf ? top - (b.rh || 0) : top; let y0 = base;
    if (w.nb) { if (w.nb >= y1 - 0.3) { gable(m, w, rf, y1, wall, seed); continue; } w.face(m, 0, w.len, w.nb - 0.1, y1, 0, k === KIND.glass ? wall : mixc(wall, 0xd8d4ca, 0.35), k === KIND.glass ? M.curtain : M.plaster, si, seed); gable(m, w, rf, y1, wall, seed); if (par && lod === 0) parapet(m, w, y1, par, trim); continue; }
    gable(m, w, rf, y1, wall, seed);
    if (w.len < 1.3) { w.face(m, 0, w.len, y0, y1, 0, wall, k === KIND.glass ? M.curtain : k === KIND.industrial ? M.metal : M.plaster, si, seed); continue; }
    const ctx = { b, m, w, lod, wall, trim, acc, seed, S, nf, fh, gh, base, top: y1 - par, y1, par, yOf, signs, area, st, si, front, street };
    if (k === KIND.shophouse) shophouseWall(ctx); else if (k === KIND.glass) curtainWall(ctx); else plainWall(ctx);
    if (par) { w.face(m, 0, w.len, y1 - par, y1, 0, k === KIND.glass ? wall : trim, k === KIND.glass ? M.curtain : M.plaster, si, seed); if (lod === 0 || top > 25) parapet(m, w, y1, par, trim); }
  }
  for (const h of b.holes) for (let i = 0; i < h.length; i++) { const a = h[i], c = h[(i + 1) % h.length]; const w = new Wall(a[0], a[1], c[0], c[1]); w.face(m, 0, w.len, base, top, 0, wall, M.facade, si, seed, 0, [0, 0, Math.max(1, Math.round(w.len / st.bay)), nf]); }
  if (base > 1.5) flatCap(m, b.p, null, base, lum(wall, 0.8), M.plaster, 0, seed, -1);
  if (flat && area > 70 && b.rs !== 6) rooftop(m, b, top - par, S, seed, lod, area, wall);
}

function gable(m, w, rf, y, c, seed) { if (!rf) return; const N = 4; const hs = []; let mx = 0; const [a0, , bm, , , , vx, vz] = rf.ridge; void a0; const b0 = w.ax * vx + w.az * vz - bm, b1 = b0 + (w.ux * vx + w.uz * vz) * w.len; const us = [0]; if (b0 * b1 < 0) us.push((w.len * b0) / (b0 - b1)); us.push(w.len); if (rf.inset) return; for (const u of us) { const h = rf.H(w.ax + w.ux * u, w.az + w.uz * u); hs.push(h); mx = Math.max(mx, h - y); } if (mx < 0.05) return; void N;
  for (let i = 0; i + 1 < us.length; i++) m.quad([...w.pt(us[i], y, 0), ...w.pt(us[i + 1], y, 0), ...w.pt(us[i + 1], Math.max(y, hs[i + 1]), 0), ...w.pt(us[i], Math.max(y, hs[i]), 0)], w.n, [us[i], y, us[i + 1], y + mx], c, M.plaster, 0, seed); }
function parapet(m, w, y, par, c) { // épaisseur et face arrière
  m.quad([...w.pt(0, y, 0), ...w.pt(w.len, y, 0), ...w.pt(w.len, y, -0.22), ...w.pt(0, y, -0.22)], [0, 1, 0], [0, 0, w.len, 0.22], c, M.concrete);
  m.quad([...w.pt(w.len, y - par, -0.22), ...w.pt(0, y - par, -0.22), ...w.pt(0, y, -0.22), ...w.pt(w.len, y, -0.22)], w.mn, [0, 0, w.len, par], c, M.concrete); }

function dome(m, b, y, rc) { let cx = 0, cz = 0; for (const [x, z] of b.p) { cx += x; cz += z; } cx /= b.p.length; cz /= b.p.length; let R = 1e9; for (const [x, z] of b.p) R = Math.min(R, Math.hypot(x - cx, z - cz)); const k = 20, N = 7; m.grow((k + 1) * (N + 1), k * N * 6); const q = m.n; for (let j = 0; j <= N; j++) for (let i = 0; i <= k; i++) { const a = (j / N) * Math.PI / 2, t = (i / k) * Math.PI * 2; const nx = Math.cos(a) * Math.cos(t), nz = Math.cos(a) * Math.sin(t), ny = Math.sin(a); m.v(cx + nx * R, y + ny * R * 0.95, cz + nz * R, nx, ny, nz, t * R, a * R, rc ?? 0x8fb0a4, M.gloss, 110); } for (let j = 0; j < N; j++) for (let i = 0; i < k; i++) { const a = q + j * (k + 1) + i; m.tri(a, a + k + 1, a + 1); m.tri(a + 1, a + k + 1, a + k + 2); } }

function canopy(m, b, walls, lod) {
  const c = b.rc ?? 0xd9d8d4; const t = 0.22; const y = Math.max(b.h, b.mh + 0.4, 2.6);
  if (b.rs === 1 || b.rs === 2) { pitched(m, b.p, y, longest(b.p), 1.2, b.rs === 2, b.rc ?? 0xffffff, M.rooftile, 0, 0, 0.2); } else flatCap(m, b.p, b.holes, y, c, M.metal, 0, 0);
  flatCap(m, b.p, b.holes, y - t, lum(c, 0.85), M.paint, 200, 0, -1); for (const w of walls) w.face(m, 0, w.len, y - t, y, 0, c, M.paint, 150);
  if (b.mh < 6 && y < 14) for (const w of walls) { const q = Math.max(1, Math.round(w.len / 6)); for (let i = 0; i < q; i++) { const p = w.pt((i / q) * w.len + 0.25, 0, -0.25); if (lod) m.box(p[0], p[2], 0, y - t, 0.09, 0.09, 0, 0xc9c9c6, M.paint, 120); else m.cyl(p[0], p[2], 0, y - t, 0.09, 0.09, 8, 0xc9c9c6, M.paint, 120); } }
}

function rooftop(m, b, y, S, seed, lod, area, wall) {
  let cx = 0, cz = 0; for (const [x, z] of b.p) { cx += x; cz += z; } cx /= b.p.length; cz /= b.p.length; const d = longest(b.p), ang = Math.atan2(-d[1], d[0]); const r = Math.sqrt(area);
  if (area > 160 && b.lv > 3) { const q = Math.min(8, r * 0.22); if (inPoly(cx, cz, b.p)) m.box(cx, cz, y, y + 3 + S(20) * 2, q, q * 0.55, ang, lum(wall, 0.92), M.plaster, 0, seed); }
  if (lod && area < 900) return; const nAc = Math.min(lod ? 5 : 16, Math.floor(area / (lod ? 180 : 60)));
  for (let i = 0; i < nAc; i++) { const x = cx + (S(30 + i) - 0.5) * r * 1.1, z = cz + (S(60 + i) - 0.5) * r * 1.1; if (!inPoly(x, z, b.p) || !inPoly(x + 1.6, z + 1.6, b.p) || !inPoly(x - 1.6, z - 1.6, b.p)) continue; const t = S(90 + i); if (t < 0.7) { const s = 0.7 + S(120 + i) * 0.9; m.box(x, z, y + 0.15, y + 0.3 + s, s, s * 0.6, ang, 0xc2c5c4, M.metal, 0, seed); if (!lod) m.cyl(x, z, y + 0.3 + s, y + 0.38 + s, s * 0.42, s * 0.42, 12, 0x3a3d3f, M.paint, 160, 0, true); } else m.cyl(x, z, y, y + 2, 0.9, 0.9, lod ? 8 : 14, 0x8fa9b5, M.gloss, 120, seed, true); }
}

// ── Mur-rideau ──
function curtainWall(c) {
  const { m, w, lod, wall, seed, base, top, nf, si, gh, yOf, signs, b } = c; const nb = Math.max(1, Math.round(w.len / 1.6));
  if (base) { w.face(m, 0, w.len, base, top, 0, wall, M.curtain, si, seed, 0, [0, 0, nb, nf]); return; }
  w.face(m, 0, w.len, gh, top, 0, wall, M.curtain, si, seed, 0, [0, 1, nb, nf]);
  if (lod) { w.face(m, 0, w.len, 0, gh, 0, 0xcfc9be, M.shopfront, 3, seed, 0, [0, 0, w.len, gh]); return; }
  // Rez-de-chaussée : hall vitré en retrait sous une corniche, poteaux
  const d = 1.6, q = Math.max(1, Math.round(w.len / 7.5)); w.face(m, 0, w.len, 0.14, gh - 0.5, -d, 0xb9b3a8, M.shopfront, 3, seed, 0, [0, 0, w.len, gh - 0.5]);
  w.block(m, 0, w.len, gh - 0.55, gh, -d, 0.12, 0xbfc3c4, M.paint, 90); for (let i = 0; i <= q; i++) { const u = Math.min(w.len - 0.45, Math.max(0.05, (i / q) * w.len - 0.2)); w.block(m, u, u + 0.42, 0, gh - 0.5, -0.5, 0.02, 0xc9c4ba, M.plaza, 0, seed); }
  m.quad([...w.pt(0, 0.15, 0), ...w.pt(w.len, 0.15, 0), ...w.pt(w.len, 0.15, -d), ...w.pt(0, 0.15, -d)], [0, 1, 0], [0, 0, w.len, d], 0xe8e2d8, M.plaza, 0, seed);
  const lim = Math.min(nf, 14); for (let i = 0; i <= nb; i++) w.block(m, Math.min(w.len - 0.06, (i / nb) * w.len), Math.min(w.len, (i / nb) * w.len + 0.06), gh, yOf(lim), 0, 0.11, lum(wall, 1.25), M.steel, 0);
  if (w.front && b.name && w.len > 9) signs?.(w, w.len / 2 - Math.min(6, w.len * 0.36), w.len / 2 + Math.min(6, w.len * 0.36), gh - 0.5, gh + 0.02, 0.14, b.name, 1, seed);
}

// ── Murs à fenêtres ──
function plainWall(c) {
  const { b, m, w, lod, wall, trim, acc, seed, S, nf, base, top, yOf, signs, gh, street } = c; const k = b.k; let si = c.si; let st = c.st;
  const long = w.len > 24; const corridor = k === KIND.hdb && long && (S(11) < 0.55 ? w.i % 2 === 0 : w.i % 2 === 1); if (corridor) { si = 15; st = STYLES[15]; }
  const nb = Math.max(1, Math.round(w.len / st.bay)), bw = w.len / nb; const mt = k === KIND.industrial ? M.metal : k === KIND.office && S(12) < 0.4 ? M.concrete : k === KIND.construction ? M.concrete : M.plaster;
  const blind = k === KIND.hdb && w.len < 14 && w.len > 5 && S(13) < 0.8; // pignon d'un bloc HDB : numéro peint
  if (blind) {
    w.face(m, 0, w.len, base, top, 0, wall, M.plaster, 0, seed); const u = w.len * 0.5; w.face(m, u - 0.9, u + 0.9, yOf(1), top, 0.015, acc, M.plaster, 0, seed);
    const no = b.no; if (no && nf > 4) signs?.(w, u - 1.9, u + 1.9, top - 4.4, top - 1.6, 0.03, no, 2, seed); return;
  }
  const lim = lod ? 0 : Math.min(nf, k === KIND.hdb || k === KIND.condo ? 9 : 8); const gfHawk = !base && b.hawker && w.len > 5; const gfShop = !base && !gfHawk && (k === KIND.mall || k === KIND.office || (k === KIND.low && w.front));
  // Partie haute (ou tout, en version simple) : dessinée par le shader, même trame
  const flat = (f0, f1) => { if (f1 > f0) w.face(m, 0, w.len, yOf(f0), f1 >= nf ? top : yOf(f1), 0, wall, M.facade, si, seed, 0, [0, f0, nb, f1]); };
  if (lod) {
    if (gfHawk) { w.face(m, 0, w.len, 0, gh, 0, trim, M.shopfront, 5, seed, 0, [0, 0, w.len, gh]); flat(1, nf); }
    else if (gfShop) { w.face(m, 0, w.len, 0, gh, 0, 0xcfc9be, M.shopfront, 0, seed, 0, [0, 0, w.len, gh]); flat(1, nf); }
    else if (k === KIND.hdb && !base) { w.face(m, 0, w.len, 0, gh, 0, wall, M.shopfront, 4, seed, 0, [0, 0, w.len, gh]); flat(1, nf); } else flat(0, nf);
  } else {
    let f0 = 0;
    if (gfHawk) { street ? street.hawker(c) : voidDeck(c); f0 = 1; } else if (gfShop) { shopfronts(c, 0, w.len, 0.14, gh); f0 = 1; } else if (k === KIND.hdb && !base) { voidDeck(c); f0 = 1; }
    for (let f = f0; f < lim; f++) { const v0 = yOf(f), v1 = f + 1 >= nf ? top : yOf(f + 1), fh = v1 - v0;
      if (st.t === 3) { slots(c, v0, v1, k); continue; } if (corridor) { corridorFloor(c, f, v0, v1, nb, bw); continue; }
      for (let i = 0; i < nb; i++) { const u0 = i * bw, u1 = u0 + bw; const o = [u0 + bw * (0.5 - st.w / 2), u0 + bw * (0.5 + st.w / 2), v0 + fh * st.sill, Math.min(v1 - 0.12, v0 + fh * (st.sill + st.h))]; if (st.t === 5) balcony(c, u0, u1, v0, v1, i, f); else windowCell(c, u0, u1, v0, v1, o, i, f, mt, st); } }
    if (lim < nf) flat(lim, nf); else if (f0 && nf === 1 && gh < top - 0.05) w.face(m, 0, w.len, gh, top, 0, wall, mt, 0, seed);
    if (k === KIND.colonial || (k === KIND.low && S(14) < 0.5) || k === KIND.office) for (let f = 1; f < lim; f++) w.block(m, 0, w.len, yOf(f) - 0.12, yOf(f) + 0.06, 0, k === KIND.colonial ? 0.16 : 0.07, trim, M.plaster, 0, seed);
    if (k === KIND.colonial) { w.block(m, 0, w.len, top - 0.7, top - 0.1, 0, 0.55, trim, M.plaster, 0, seed); for (let i = 0; i <= nb; i++) { const u = Math.max(0, Math.min(w.len - 0.5, i * bw - 0.25)); w.block(m, u, u + 0.5, 0.2, top - 0.7, 0, 0.22, trim, M.plaster, 0, seed); } }
    if (k === KIND.house && w.front && nf > 1 && w.len > 6) { const u = w.len * (0.3 + 0.3 * S(15)); w.block(m, u - 1.7, u + 1.7, 2.75, 2.95, 0, 2.6, trim, M.plaster, 0, seed); for (const q of [-1.55, 1.35]) w.block(m, u + q, u + q + 0.2, 0, 2.75, 2.3, 2.5, trim, M.plaster, 0, seed); }
  }
  if (!lod && w.front && b.name && (k === KIND.mall || k === KIND.office || k === KIND.school || k === KIND.condo) && w.len > 10) { const L = Math.min(7, w.len * 0.35); signs?.(w, w.len / 2 - L, w.len / 2 + L, gh - 0.1, gh + 0.95, 0.14, b.name, 1, seed); }
  if (k === KIND.mall && w.front && w.len > 24 && b.h > 14) { const u = w.len * 0.3; w.block(m, u, u + 9, gh + 1.6, gh + 7, 0, 0.3, 0xffffff, M.screen, 0, seed); }
}

function windowCell(c, u0, u1, v0, v1, o, i, f, mt, st) {
  const { m, w, wall, seed, S, b, trim, acc } = c; const r = hash(b.id * 13 + f * 71 + i * 7 + w.i * 101), k = b.k; const rs = Math.floor(r * 255), d = -st.d;
  w.pierced(m, u0, u1, v0, v1, o, wall, mt, 0, seed); w.reveal(m, o[0], o[1], o[2], o[3], d, 0, lum(wall, 0.94), mt, 0, seed);
  w.face(m, o[0], o[1], o[2], o[3], d, 0xffffff, M.glass, k === KIND.office ? 1 : 0, rs, 0, [0, 0, o[1] - o[0], o[3] - o[2]]);
  const fr = k === KIND.colonial ? 0x4a5a50 : r < 0.5 ? 0xd9d9d6 : 0x55585a; const W = o[1] - o[0], n = W > 2.2 ? 4 : W > 1.3 ? 3 : 2; const t = 0.05;
  for (let q = 0; q <= n; q++) { const u = o[0] + (W - t) * (q / n); w.face(m, u, u + t, o[2], o[3], d + 0.035, fr, M.paint, 110); } w.face(m, o[0], o[1], o[2], o[2] + t, d + 0.036, fr, M.paint, 110); w.face(m, o[0], o[1], o[3] - t, o[3], d + 0.036, fr, M.paint, 110); if (o[3] - o[2] > 1.3) w.face(m, o[0], o[1], o[2] + (o[3] - o[2]) * 0.68, o[2] + (o[3] - o[2]) * 0.68 + t, d + 0.036, fr, M.paint, 110);
  w.block(m, o[0] - 0.08, o[1] + 0.08, o[2] - 0.09, o[2], 0, 0.1, trim, M.concrete, 0, seed);
  if (k === KIND.hdb || k === KIND.house || k === KIND.low) { w.block(m, o[0] - 0.12, o[1] + 0.12, o[3] + 0.06, o[3] + 0.14, 0, k === KIND.hdb ? 0.45 : 0.3, trim, M.plaster, 0, seed);
    if (r > 0.42 && f > 0) { const x = Math.min(u1 - 0.95, o[1] + 0.12); if (x > u0) ac(w, m, x, v0 + 0.25, rs); }
    if (k === KIND.hdb && r < 0.3 && f > 0) laundry(w, m, (o[0] + o[1]) / 2, o[2] - 0.15, r); }
  if (k === KIND.colonial) w.block(m, o[0] - 0.2, o[1] + 0.2, o[3] + 0.1, o[3] + 0.32, 0, 0.24, trim, M.plaster, 0, seed);
  void S; void acc;
}
function ac(w, m, u, v, s) { w.block(m, u, u + 0.8, v, v + 0.56, 0.1, 0.42, 0xdedfdb, M.paint, 150, s); const p = w.pt(u + 0.33, v + 0.28, 0.425); void p; w.face(m, u + 0.08, u + 0.56, v + 0.05, v + 0.51, 0.425, 0x4a4d4f, M.louvre, 0, s); w.block(m, u + 0.03, u + 0.77, v - 0.05, v, 0, 0.44, 0x8d9091, M.steel, 0); }
function laundry(w, m, u, v, r) { // perches à linge en bambou
  for (let q = 0; q < 2; q++) { const x = u + (q - 0.5) * 0.7; m.tube([w.pt(x, v, 0), w.pt(x, v + 0.12, 2.3)], 0.018, 4, 0xb79a62, M.paint, 200); for (let j = 0; j < 4; j++) { const d = 0.5 + j * 0.45, h = 0.45 + hash(j * 7 + q + Math.floor(r * 999)) * 0.35; const col = pick([0xe8e6e0, 0x5a7fa8, 0xb8564a, 0xe2c25e, 0x5f8f6a, 0x33383f, 0xd58aa0], hash(j * 3 + q * 11 + Math.floor(r * 777))); const a = w.pt(x, v + 0.05 + d * 0.05, d), b = w.pt(x, v + 0.05 + d * 0.05, d + 0.36); m.quad([a[0], a[1] - h, a[2], b[0], b[1] - h, b[2], b[0], b[1], b[2], a[0], a[1], a[2]], w.u, [0, 0, 1, 1], col, M.paint, 235, 0, 1); } } }

function balcony(c, u0, u1, v0, v1, i, f) {
  const { m, w, wall, seed, b, trim, S } = c; const r = hash(b.id * 13 + f * 71 + i * 7 + w.i * 101), rs = Math.floor(r * 255), bw = u1 - u0; const has = f > 0 && (i + (S(17) < 0.5 ? 0 : 1)) % 2 === 0; const o = [u0 + bw * 0.14, u1 - bw * 0.14, v0 + (has ? 0.08 : 0.85), v1 - 0.42];
  w.pierced(m, u0, u1, v0, v1, o, wall, M.plaster, 0, seed); w.reveal(m, o[0], o[1], o[2], o[3], -0.2, 0, lum(wall, 0.92), M.plaster, 0, seed); w.face(m, o[0], o[1], o[2], o[3], -0.2, 0xffffff, M.glass, 0, rs, 0, [0, 0, o[1] - o[0], o[3] - o[2]]);
  for (let q = 0; q <= 3; q++) { const u = o[0] + (o[1] - o[0] - 0.06) * (q / 3); w.face(m, u, u + 0.06, o[2], o[3], -0.16, 0x3f4345, M.paint, 90); }
  if (!has) return; const D = 1.35; w.block(m, u0 + 0.1, u1 - 0.1, v0 - 0.16, v0 + 0.02, 0, D, trim, M.plaster, 0, seed); const g = 0x9fb8bc;
  w.face(m, u0 + 0.14, u1 - 0.14, v0 + 0.1, v0 + 1.05, D - 0.05, g, M.steel, 1); w.block(m, u0 + 0.1, u1 - 0.1, v0 + 1.05, v0 + 1.11, D - 0.09, D - 0.02, 0xb9bcbc, M.steel, 0);
  for (const u of [u0 + 0.12, u1 - 0.16]) w.block(m, u, u + 0.04, v0, v0 + 1.05, 0.05, D - 0.05, g, M.steel, 1);
  if (r > 0.6) { const p = w.pt(u0 + 0.6, 0, D - 0.45); m.cyl(p[0], p[2], v0, v0 + 0.4, 0.14, 0.2, 8, 0xa0634a, M.paint, 200); m.cyl(p[0], p[2], v0 + 0.4, v0 + 1.3, 0.38, 0.12, 7, 0x4f7a3a, M.grass, 0, rs); }
}
function corridorFloor(c, f, v0, v1, nb, bw) {
  const { m, w, wall, trim, acc, seed, b } = c; const D = 1.4; const L = w.len;
  w.block(m, 0, L, v0 - 0.12, v0 + 0.03, -D, 0.03, trim, M.concrete, 0, seed); w.block(m, 0, L, v0, v0 + 1.05, -0.14, 0.02, f % 5 === 0 ? acc : wall, M.plaster, 0, seed);
  for (let i = 0; i < nb; i++) { const u0 = i * bw, r = hash(b.id * 13 + f * 71 + i * 7 + w.i * 101), rs = Math.floor(r * 255); const dr = [u0 + bw * 0.12, u0 + bw * 0.12 + 0.95, v0 + 0.03, v0 + 2.1], o = [u0 + bw * 0.52, u0 + bw * 0.92, v0 + 1.0, v0 + 2.1];
    w.face(m, u0, dr[0], v0, v1, -D, wall, M.plaster, 0, seed); w.face(m, dr[1], o[0], v0, v1, -D, wall, M.plaster, 0, seed); w.face(m, o[1], u0 + bw, v0, v1, -D, wall, M.plaster, 0, seed); w.face(m, dr[0], dr[1], dr[3], v1, -D, wall, M.plaster, 0, seed); w.face(m, o[0], o[1], v0, o[2], -D, wall, M.plaster, 0, seed); w.face(m, o[0], o[1], o[3], v1, -D, wall, M.plaster, 0, seed);
    w.face(m, dr[0], dr[1], dr[2], dr[3], -D - 0.04, pick([0x7a5238, 0x5d6d72, 0x8c8a82, 0x5a3a2a], r), M.wood, 0, rs); w.face(m, o[0], o[1], o[2], o[3], -D - 0.06, 0xffffff, M.glass, 0, rs, 0, [0, 0, o[1] - o[0], o[3] - o[2]]); w.face(m, o[0], o[1], o[2], o[3], -D + 0.04, 0xbfc3c4, M.louvre, 1, rs);
    if (r > 0.7) { const p = w.pt(u0 + bw * 0.5, 0, -D + 0.3); m.cyl(p[0], p[2], v0 + 0.03, v0 + 0.35, 0.12, 0.17, 7, 0xa0634a, M.paint, 200); m.cyl(p[0], p[2], v0 + 0.35, v0 + 1.0, 0.3, 0.1, 6, 0x4f7a3a, M.grass, 0, rs); } }
  w.face(m, 0, L, v1 - 0.13, v1 - 0.125, -D, trim, M.plaster); const q = Math.max(1, Math.round(L / (bw * 3))); for (let i = 0; i <= q; i++) { const u = Math.max(0, Math.min(L - 0.3, (i / q) * L - 0.15)); w.block(m, u, u + 0.3, v0, v1, -0.3, 0.03, trim, M.plaster, 0, seed); }
}
function voidDeck(c) { const { m, w, gh, trim, wall, acc, seed, S, b, street } = c; const L = w.len, q = Math.max(1, Math.round(L / 6.6)); w.face(m, 0, L, 0.14, gh, -7.5, lum(wall, 0.93), M.plaster, 0, seed); w.block(m, 0, L, gh - 0.55, gh, -0.4, 0.02, trim, M.plaster, 0, seed);
  for (let i = 0; i <= q; i++) { const u = Math.max(0, Math.min(L - 0.5, (i / q) * L - 0.25)); w.block(m, u, u + 0.5, 0, gh - 0.5, -0.8, 0, i % 3 === 1 ? acc : trim, M.plaster, 0, seed); w.block(m, u, u + 0.5, 0, gh - 0.5, -4.6, -4.1, trim, M.plaster, 0, seed); }
  m.quad([...w.pt(0, gh - 0.02, -7.5), ...w.pt(L, gh - 0.02, -7.5), ...w.pt(L, gh - 0.02, 0), ...w.pt(0, gh - 0.02, 0)], [0, -1, 0], [0, 0, L, 7.5], 0xe9e6df, M.plaster, 0, seed); m.quad([...w.pt(0, 0.15, 0), ...w.pt(L, 0.15, 0), ...w.pt(L, 0.15, -7.5), ...w.pt(0, 0.15, -7.5)], [0, 1, 0], [0, 0, L, 7.5], 0xe6e2da, M.path, 0, seed);
  for (let i = 0; i < q; i++) if (hash(b.id + i * 5) < 0.35) { const u = (i + 0.5) / q * L; const p = w.pt(u, 0, -2.4); m.cyl(p[0], p[2], 0.15, 0.85, 0.12, 0.12, 8, 0xc9c4ba, M.concrete); m.cyl(p[0], p[2], 0.85, 0.93, 0.6, 0.6, 14, 0xc96f4a, M.concrete, 0, 0, true); for (let s = 0; s < 4; s++) { const a = s * 1.57 + 0.4; m.cyl(p[0] + Math.cos(a) * 1.05, p[2] + Math.sin(a) * 1.05, 0.15, 0.6, 0.18, 0.2, 9, 0xc9c4ba, M.concrete, 0, 0, true); const sd = hash(b.id * 7 + i * 5 + s); if (sd < 0.45) street?.man([p[0] + Math.cos(a) * 1.05, 0, p[2] + Math.sin(a) * 1.05], 0.28, Math.PI - a, 1, 0, sd * 2.2, sd < 0.3 ? 8 : -1); } } void S; }
function slots(c, v0, v1, k) { const { m, w, wall, trim, seed } = c; const L = w.len, D = k === KIND.construction ? 5 : 3.5; w.block(m, 0, L, v0 - 0.18, v0 + 0.16, -D, 0.02, trim, M.concrete, 0, seed); if (k !== KIND.construction) w.block(m, 0, L, v0 + 0.1, v0 + 1.1, -0.15, 0.03, wall, M.plaster, 0, seed); w.face(m, 0, L, v0, v1, -D, 0x6d6a66, M.dark, 0, seed); const q = Math.max(1, Math.round(L / 8)); for (let i = 0; i <= q; i++) { const u = Math.max(0, Math.min(L - 0.4, (i / q) * L - 0.2)); w.block(m, u, u + 0.4, v0, v1, -0.7, 0, trim, M.concrete, 0, seed); } m.quad([...w.pt(0, v1 - 0.18, -D), ...w.pt(L, v1 - 0.18, -D), ...w.pt(L, v1 - 0.18, 0), ...w.pt(0, v1 - 0.18, 0)], [0, -1, 0], [0, 0, L, D], 0xbdb9b2, M.concrete, 0, seed); }

function shopfronts(c, a, bEnd, v0, v1) { // suite de boutiques avec bandeau d'enseigne et store
  const { m, w, wall, trim, seed, b, signs, S, street } = c; const L = bEnd - a, q = Math.max(1, Math.round(L / 5.2)), bw = L / q; const hs = Math.min(0.85, (v1 - v0) * 0.2); w.face(m, a, bEnd, 0, v0, 0, trim, M.concrete);
  for (let i = 0; i < q; i++) { const u0 = a + i * bw, u1 = u0 + bw, r = hash(b.id * 17 + i * 91 + w.i * 7), rs = Math.floor(r * 255), shop = shopAt(b, i, b.id * 5 + w.i * 3); const o = [u0 + 0.28, u1 - 0.28, v0 + 0.02, v1 - hs - 0.25];
    w.pierced(m, u0, u1, v0, v1, o, wall, M.plaster, 0, seed); w.reveal(m, o[0], o[1], o[2], o[3], -0.35, 0, lum(wall, 0.8), M.plaster, 0, seed); if (r < 0.12) w.face(m, o[0], o[1], o[2], o[3], -0.3, 0xa9aeb0, M.louvre, 2, rs); else { w.face(m, o[0], o[1], o[2], o[3], -0.35, 0xffffff, M.glass, 2, rs, 16 + shop.t, [0, 0, o[1] - o[0], o[3] - o[2]]); for (const t of [0, 0.32, 0.55, 1]) { const u = o[0] + (o[1] - o[0] - 0.07) * t; w.face(m, u, u + 0.07, o[2], o[3], -0.31, 0x3a3d3e, M.paint, 90); } w.face(m, o[0], o[1], o[2], o[2] + 0.12, -0.31, 0x3a3d3e, M.paint, 90); }
    signs?.(w, u0 + 0.35, u1 - 0.35, v1 - hs - 0.12, v1 - 0.12, 0.09, r < 0.12 ? '' : shop.n, 0, rs); if (street && r >= 0.12 && street.free(w, (u0 + u1) / 2, 1.2)) { const deep = street.free(w, (u0 + u1) / 2, 2.6) ? 2.4 : 1.3; street.front(w, shop.t, o[0] + (o[1] - o[0]) * 0.02, o[0] + (o[1] - o[0]) * 0.98, 0.14, 0.08, deep, rs + i); if (deep > 2) street.terrace(w, shop.t, u0 + 0.3, u1 - 0.3, rs + i); if (r > 0.6) street.blade(w, u1 - 0.1, v1 - 0.1, v1 + 0.55, 0.25, 1.25, shop.n, rs, signs); }
    if (r > 0.4) { const col = pick([0xb8463a, 0x2f6a52, 0xe8e2d4, 0x2d5476, 0xd8a03c], hash(rs + 5)); const y = v1 - hs - 0.2; m.quad([...w.pt(u0 + 0.2, y - 0.5, 1.25), ...w.pt(u1 - 0.2, y - 0.5, 1.25), ...w.pt(u1 - 0.2, y, 0.04), ...w.pt(u0 + 0.2, y, 0.04)], [w.nx * 0.38, 0.92, w.nz * 0.38], [0, 0, bw, 1.3], col, M.paint, 225, 0, 1); w.face(m, u0 + 0.2, u1 - 0.2, y - 0.72, y - 0.5, 1.25, col, M.paint, 225, 0, 3); } } void S;
}

// ── Shophouses ──
function shophouseWall(c) {
  const { b, m, w, lod, wall, trim, seed, S, nf, top, y1, gh, yOf, signs, street } = c; const st = STYLES[1];
  if (!w.front) { const nb = Math.max(1, Math.round(w.len / 2.6)); w.face(m, 0, w.len, 0, y1, 0, mixc(wall, 0xdcd8ce, 0.5), w.len > 3 && w.len < 12 ? M.facade : M.plaster, 0, seed, 0, w.len > 3 && w.len < 12 ? [0, 0, nb, nf] : undefined);
    if (!lod && w.len > 3.5) for (let f = 0; f < nf; f++) if (S(40 + f) > 0.3) ac(w, m, 0.4 + S(44 + f) * (w.len - 1.6), yOf(f) + 1.6, seed); return; }
  const units = Math.max(1, Math.round(w.len / 6.2)), uw = w.len / units; const deep = 2.2; const shut = pick(PAL.shutter, S(8)); const style = S(9) < 0.42 ? 1 : S(9) < 0.8 ? 0 : 2; // 0 sobre, 1 tardif orné, 2 Art déco
  if (lod) { w.face(m, 0, w.len, 0, gh, 0, wall, M.shopfront, 1, seed, 0, [0, 0, w.len, gh]); w.face(m, 0, w.len, gh, y1, 0, wall, M.facade, 1, seed, 0, [0, 1, units * 3, nf]); return; }
  // Rez-de-chaussée : arcade (« five-foot way »)
  const beam = gh - 0.62; w.block(m, 0, w.len, beam, gh, -deep, 0, wall, M.plaster, 0, seed); w.block(m, 0, w.len, gh - 0.1, gh + 0.1, 0, 0.12, trim, M.plaster, 0, seed);
  m.quad([...w.pt(0, 0.17, 0), ...w.pt(w.len, 0.17, 0), ...w.pt(w.len, 0.17, -deep), ...w.pt(0, 0.17, -deep)], [0, 1, 0], [0, 0, w.len, deep], 0xffffff, M.peranakan, 0, seed); w.face(m, 0, w.len, 0, 0.17, 0, 0xb9b2a6, M.plaza);
  for (const e of [0, w.len]) { const o = e ? w.mu : w.u; const P = (v, d) => w.pt(e, v, d); const q = e ? [...P(0.17, -deep), ...P(0.17, -0.3), ...P(beam, -0.3), ...P(beam, -deep)] : [...P(0.17, -0.3), ...P(0.17, -deep), ...P(beam, -deep), ...P(beam, -0.3)]; void o; void q; }
  for (let u = 0; u < units; u++) {
    const a = u * uw, z = a + uw, r = hash(b.id * 17 + u * 91), rs = Math.floor(r * 255), shop = shopAt(b, u, b.id); const cw = 0.42;
    for (const x of u === units - 1 ? [a, z - cw] : [a]) { w.block(m, x, x + cw, 0, beam, -cw, 0.02, trim, M.plaster, 0, seed); w.block(m, x - 0.03, x + cw + 0.03, beam - 0.3, beam - 0.12, -cw, 0.06, trim, M.plaster, 0, seed); w.block(m, x - 0.03, x + cw + 0.03, 0.17, 0.6, -cw, 0.05, lum(wall, 0.72), M.plaster, 0, seed); }
    // fond : porte et devanture
    const v0 = 0.17, D = -deep; const dw = 1.15; const dr = [a + 0.45, a + 0.45 + dw], sh = [dr[1] + 0.35, z - 0.35]; const hh = Math.min(beam - 0.15, 2.95);
    w.face(m, a, dr[0], v0, beam, D, wall, M.plaster, 0, seed); w.face(m, dr[1], sh[0], v0, beam, D, wall, M.plaster, 0, seed); w.face(m, sh[1], z, v0, beam, D, wall, M.plaster, 0, seed); w.face(m, dr[0], dr[1], hh, beam, D, wall, M.plaster, 0, seed); w.face(m, sh[0], sh[1], hh, beam, D, wall, M.plaster, 0, seed);
    for (const g of [0, 0.5]) w.block(m, dr[0] + dw * g, dr[0] + dw * (g + 0.5) - 0.02, v0, hh, D - 0.08, D - 0.03, shut, M.louvre, 1, rs);
    if (r < 0.16) w.face(m, sh[0], sh[1], v0, hh, D - 0.05, 0x9aa0a2, M.louvre, 2, rs); else { w.face(m, sh[0], sh[1], v0 + 0.45, hh, D - 0.12, 0xffffff, M.glass, 2, rs, 16 + shop.t, [0, 0.45, sh[1] - sh[0], hh - v0]); w.block(m, sh[0], sh[1], v0, v0 + 0.45, D - 0.15, D + 0.03, lum(shut, 0.9), M.wood, 0, rs); w.reveal(m, sh[0], sh[1], v0 + 0.45, hh, D - 0.12, D, lum(wall, 0.8), M.plaster); for (const t of [0, 0.5, 1]) { const x = sh[0] + (sh[1] - sh[0] - 0.08) * t; w.face(m, x, x + 0.08, v0 + 0.45, hh, D - 0.07, shut, M.paint, 140); } }
    signs?.(w, a + 0.55, z - 0.55, beam + 0.06, gh - 0.14, 0.05, r < 0.16 ? '' : shop.n, 0, rs); if (street && r >= 0.16) { street.front(w, shop.t, a + 0.55, z - 0.35, 0.17, D, 1.75, rs + u); street.terrace(w, shop.t, a + 0.4, z - 0.4, rs + u); if (r > 0.45) street.blade(w, a + 0.25, gh + 0.35, gh + 0.95, 0.2, 1.05, shop.n, rs, signs); }
    if (r > 0.35) { const p = w.pt((a + z) / 2, 0, -deep / 2); m.cyl(p[0], p[2], beam - 0.55, beam - 0.12, 0.17, 0.17, 10, r > 0.65 ? 0xc8322a : 0xe9e2cf, M.light, 1, rs, true); }
    if (r > 0.5 && !FOODY(shop.t)) { const p = w.pt(dr[1] + 0.15, 0, D + 0.28); m.cyl(p[0], p[2], 0.17, 0.6, 0.15, 0.2, 9, 0x3f6f86, M.gloss, 90); m.cyl(p[0], p[2], 0.6, 1.35, 0.32, 0.1, 7, 0x4f7a3a, M.grass, 0, rs); }
    // étages : trois baies à volets persiennés, impostes, pilastres
    for (let f = 1; f < nf; f++) {
      const f0 = yOf(f), f1 = f + 1 >= nf ? top : yOf(f + 1), h = f1 - f0; const nW = style === 2 ? 2 : 3, bw = uw / nW; const deco = style === 2;
      for (let i = 0; i < nW; i++) { const u0 = a + i * bw, W = bw * (deco ? 0.66 : 0.58), x0 = u0 + (bw - W) / 2, x1 = x0 + W; const s = f0 + (deco ? 0.9 : 0.42), t0 = Math.min(f1 - 0.55, s + (deco ? 1.5 : 2.05)), rr = hash(b.id * 31 + f * 7 + i + u * 13); const o = [x0, x1, s, t0];
        w.pierced(m, u0, u0 + bw, f0, f1, o, wall, M.plaster, 0, seed); w.reveal(m, x0, x1, s, t0, -0.16, 0, trim, M.plaster, 0, seed); w.face(m, x0, x1, s, t0, -0.16, 0xffffff, M.glass, 0, Math.floor(rr * 255), 0, [0, 0, W, t0 - s]);
        if (deco) { for (let q = 0; q <= 3; q++) w.face(m, x0 + ((W - 0.045) * q) / 3, x0 + ((W - 0.045) * q) / 3 + 0.045, s, t0, -0.12, shut, M.paint, 120); for (let q = 0; q <= 3; q++) w.face(m, x0, x1, s + ((t0 - s - 0.045) * q) / 3, s + ((t0 - s - 0.045) * q) / 3 + 0.045, -0.118, shut, M.paint, 120); w.block(m, x0 - 0.15, x1 + 0.15, t0 + 0.12, t0 + 0.22, 0, 0.4, trim, M.plaster, 0, seed); }
        else { // imposte vitrée, deux vantaux fermés ou rabattus
          const tr = t0 - 0.42; w.block(m, x0, x1, tr - 0.05, tr, -0.16, -0.06, shut, M.paint, 150); const open = rr < 0.38; for (const g of [0, 1]) { if (open) { const q = g ? x1 : x0; const e = g ? 1 : -1; const u1 = q + e * W * 0.44; w.block(m, Math.min(q, u1), Math.max(q, u1), s + 0.03, tr - 0.05, 0.02, 0.06, shut, M.louvre, 1, seed); } else w.block(m, x0 + (g * W) / 2 + 0.012, x0 + ((g + 1) * W) / 2 - 0.012, s + 0.02, tr - 0.05, -0.13, -0.07, shut, M.louvre, 1, seed); }
          w.block(m, x0 - 0.1, x1 + 0.1, s - 0.12, s, 0, 0.13, trim, M.plaster, 0, seed);
          if (style === 1) { arch(m, w, (x0 + x1) / 2, t0, W / 2 + 0.1, trim, seed); for (let q = 0; q < 5; q++) { const bx = x0 + (W * (q + 0.5)) / 5; w.block(m, bx - 0.035, bx + 0.035, f0 + 0.1, s - 0.12, 0, 0.06, trim, M.plaster, 0, seed); } } else w.block(m, x0 - 0.1, x1 + 0.1, t0 + 0.05, t0 + 0.17, 0, 0.1, trim, M.plaster, 0, seed); } }
      if (style !== 2) for (let i = 0; i <= nW; i++) { const u = Math.max(a, Math.min(z - 0.24, a + i * bw - 0.12)); if (style === 0 && i && i < nW) continue; w.block(m, u, u + 0.24, f0 + 0.1, f1 - 0.22, 0, 0.09, trim, M.plaster, 0, seed); w.block(m, u - 0.05, u + 0.29, f1 - 0.36, f1 - 0.22, 0, 0.14, trim, M.plaster, 0, seed); }
      if (f + 1 < nf) w.block(m, a, z, f1 - 0.1, f1 + 0.08, 0, 0.14, trim, M.plaster, 0, seed);
    }
  }
  // Corniche et attique
  w.block(m, 0, w.len, y1 - 0.2, y1 + 0.04, 0, 0.32, trim, M.plaster, 0, seed); w.block(m, 0, w.len, y1 - 0.32, y1 - 0.2, 0, 0.2, trim, M.plaster, 0, seed);
  if (style > 0) { const ph = style === 2 ? 1.0 : 0.72; w.block(m, 0, w.len, y1 + 0.04, y1 + ph, -0.22, 0, wall, M.plaster, 0, seed); w.block(m, 0, w.len, y1 + ph, y1 + ph + 0.1, -0.26, 0.06, trim, M.plaster, 0, seed); if (style === 2) { const u = w.len / 2; w.block(m, u - 0.9, u + 0.9, y1 + 0.04, y1 + 1.7, -0.24, 0.1, trim, M.plaster, 0, seed); w.block(m, u - 0.12, u + 0.12, y1 - 1, y1 + 2.1, -0.2, 0.22, wall, M.plaster, 0, seed); } }
}
function arch(m, w, u, v, r, c, seed) { const N = 7; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI, b = ((i + 1) / N) * Math.PI; const R1 = r, R0 = r - 0.13; const P = (t, R, d) => w.pt(u - Math.cos(t) * R, v + Math.sin(t) * R * 0.42 + 0.02, d); m.quad([...P(b, R0, 0.09), ...P(a, R0, 0.09), ...P(a, R1, 0.09), ...P(b, R1, 0.09)].length ? [...P(a, R0, 0.09), ...P(b, R0, 0.09), ...P(b, R1, 0.09), ...P(a, R1, 0.09)] : [], w.n, [0, 0, 0.3, 0.13], c, M.plaster, 0, seed); m.quad([...P(a, R1, 0.09), ...P(b, R1, 0.09), ...P(b, R1, 0), ...P(a, R1, 0)], [0, 1, 0], [0, 0, 0.3, 0.09], c, M.plaster, 0, seed); } }
export { flatCap, offsetPoly, inPoly, longest, lum, mixc, pick, Mesh };
