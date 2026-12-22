// Étape 2 : jeux bruts → monde du jeu. Un fichier binaire par cellule de 256 m, plus la ville lointaine.
// Uniquement des données ouvertes (OSM, Trees.sg, URA). Aucune tuile Google.
// Usage : node build-world.mjs [--box=ouest,sud,est,nord en mètres] pour ne refaire qu'une zone.
import path from 'node:path';
import os from 'node:os';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { CELL, TILE, G, KIND, PROP, toLocal, hash } from '../src/shared.js';
import { encodePack } from '../src/pack.js';
import { Grid, Line, areaOf, bboxOf, centroid, dist, inRing, segCross, segDist } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const RAW = path.join(ROOT, 'data/web/raw');
const OUT = path.join(ROOT, 'data/web/public/world');
await mkdir(OUT, { recursive: true });
const box = process.argv.find((a) => a.startsWith('--box='))?.slice(6).split(',').map(Number);
const t0 = Date.now(); const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s]`, ...a);
const load = async (n) => JSON.parse(await readFile(path.join(RAW, `${n}.json`), 'utf8'));
const num = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : 0; };

const cells = new Map();
const cellAt = (cx, cy) => { const k = `${cx}_${cy}`; let c = cells.get(k); if (!c) cells.set(k, (c = { cx, cy, roads: [], areas: [], blds: [], bldPolys: [], trees: [], props: [], marks: [], edges: [], poi: [], barriers: [], parked: [] })); return c; };
const cellOf = (x, y) => cellAt(Math.floor(x / CELL), Math.floor(y / CELL));
const forCells = ([a, b, c, d], fn, m = 0) => { for (let i = Math.floor((a - m) / CELL); i <= Math.floor((c + m) / CELL); i++) for (let j = Math.floor((b - m) / CELL); j <= Math.floor((d + m) / CELL); j++) fn(cellAt(i, j)); };
const names = ['']; const nameIdx = new Map([['', 0]]);
const nameId = (n) => { if (!n) return 0; let i = nameIdx.get(n); if (i === undefined) { i = names.length; names.push(n); nameIdx.set(n, i); } return i; };

// ───────────── Quartiers (style urbain ou résidentiel) ─────────────
const areasUra = JSON.parse(await readFile(path.join(ROOT, 'data/areas.json'), 'utf8'));
const paGrid = new Grid(1000);
for (const a of areasUra.planningAreas) for (const poly of a.p) { const r = poly[0].map(([lo, la]) => toLocal(lo, la)); paGrid.add(bboxOf(r), { n: a.pa, r }); }
const paAt = (x, y) => paGrid.at(x, y).find((a) => inRing(x, y, a.r))?.n ?? '';
const SHOP_PA = new Set(['Outram', 'Downtown Core', 'Singapore River', 'Rochor', 'Kallang', 'Geylang', 'Novena', 'Museum', 'Orchard', 'Bukit Merah', 'Marine Parade', 'River Valley']);
const URBAN_PA = new Set(['Outram', 'Downtown Core', 'Singapore River', 'Rochor', 'Museum', 'Orchard', 'Marina South', 'Straits View']);

// ───────────── Routes ─────────────
const CLS = { motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4, unclassified: 5, residential: 5, living_street: 5, busway: 5, service: 6, track: 6, pedestrian: 7, footway: 8, path: 8, steps: 8, corridor: 8, cycleway: 9 };
const roads = [];
for (const r of await load('roads')) {
  const t = r.t; const link = /_link$/.test(t.highway); const c = CLS[t.highway.replace('_link', '')];
  if (c === undefined || t.indoor === 'yes' || t.highway === 'corridor') continue;
  if (t.tunnel && t.tunnel !== 'building_passage' && t.tunnel !== 'no') continue;
  if (num(t.layer) < 0 && c >= 7) continue;
  if (num(t.level) < 0) continue;
  const one = t.oneway === 'yes' || t.junction === 'roundabout' || c === 0 ? 1 : 0;
  let lanes = Math.round(num(t.lanes)) || [4, 3, 3, 2, 2, one ? 1 : 2, one ? 1 : 2, 0, 0, 0][c];
  if (link && !t.lanes) lanes = 1;
  const lw = c <= 1 ? 3.5 : c === 6 ? 2.7 : 3.25;
  let w = c <= 6 ? lanes * lw + (c <= 4 ? 0.8 : 0.4) : c === 7 ? 6 : c === 9 ? 2.6 : 2.2;
  if (c === 5) w = Math.max(w, one ? 5 : 6.4);
  if (c === 6) w = t.service === 'parking_aisle' ? 5.8 : t.service === 'alley' ? 3.4 : Math.max(w, 4.4);
  if (num(t.width) && c >= 7) w = Math.min(14, Math.max(1.5, num(t.width)));
  const bridge = (t.bridge && t.bridge !== 'no') || (num(t.layer) > 0 && c >= 7);
  roads.push({ c, one, lanes, w, link, lw, p: r.p, name: t.name, bridge, layer: Math.max(bridge ? 1 : 0, num(t.layer)), steps: t.highway === 'steps', covered: t.covered === 'yes', sw: t.sidewalk, svc: t.service, turn: t['turn:lanes'], alley: t.service === 'alley' });
}
log(roads.length, 'voies');

// Hauteurs : un pont ne monte que s'il enjambe une route ou des rails. Sinon (pont sur l'eau) il reste plat.
const rails = (await load('rail')).filter((r) => !r.t.tunnel && num(r.t.layer) >= 0);
const segGrid = new Grid(80);
for (const r of roads) for (let i = 1; i < r.p.length; i++) segGrid.add(bboxOf([r.p[i - 1], r.p[i]]), [r, r.p[i - 1], r.p[i]]);
const vkey = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
const verts = new Map();
for (const r of roads) if (r.c <= 9) r.p.forEach((p, i) => { const k = vkey(p); let v = verts.get(k); if (!v) verts.set(k, (v = { p, adj: [], ground: 0, up: 0, foot: 0, road: false, w: 0 })); if (i) { const q = vkey(r.p[i - 1]); const d = dist(p, r.p[i - 1]); v.adj.push([q, d, r]); verts.get(q).adj.push([k, d, r]); } if (!r.bridge && r.c <= 5) v.ground++; if (r.c <= 6) { v.road = true; v.w = Math.max(v.w, r.w); } });
let up = 0;
for (const r of roads) if (r.bridge) {
  let need = false;
  for (let i = 1; i < r.p.length && !need; i++) for (const [o, a, b] of segGrid.query(bboxOf([r.p[i - 1], r.p[i]]))) {
    if (o === r || o.layer >= r.layer || o.c > 6 || o.p[0] === r.p.at(-1)) continue;
    if (segCross(r.p[i - 1], r.p[i], a, b)) { need = true; break; }
  }
  if (!need) continue;
  up++;
  const H = Math.min(3, r.layer) * 6 - 0.4;
  for (const p of r.p) { const v = verts.get(vkey(p)); if (r.c <= 6) v.up = Math.max(v.up, H); else v.foot = Math.max(v.foot, H); }
}
const relax = (init, slopeOf, better, step, on) => {
  const heap = init.slice(); const val = new Map();
  heap.sort((a, b) => better(a[1], b[1]) ? 1 : -1);
  while (heap.length) {
    const [k, h] = heap.pop(); if (val.has(k)) continue; val.set(k, h);
    for (const [q, d, r] of verts.get(k).adj) { if (val.has(q) || !on(r)) continue; const nh = step(h, d * slopeOf(r)); if (nh === null) continue; let i = heap.length; while (i > 0 && better(heap[i - 1][1], nh)) i--; heap.splice(i, 0, [q, nh]); }
  }
  return val;
};
const slope = (r) => (r.steps ? 0.55 : r.c >= 7 ? (r.bridge ? 0.01 : 0.12) : r.bridge ? 0.035 : 0.065);
const gSlope = (r) => (r.steps ? 0.6 : r.c >= 7 ? 0.35 : 0.1);
// 1. Les routes : seuls les ponts routiers les soulèvent. Une passerelle piétonne qui touche une rue ne la déforme jamais.
const car = (r) => r.c <= 6, foot = (r) => r.c >= 7, high = (a, b) => a > b, low = (a, b) => a < b, down = (h, d) => (h - d > 0.05 ? h - d : null), climb = (h, d) => (h + d < 18 ? h + d : null);
const upVal = relax([...verts].filter(([, v]) => v.up > 0).map(([k, v]) => [k, v.up]), slope, high, down, car);
const gVal = relax([...upVal.keys()].filter((k) => { const v = verts.get(k); return !v.up && v.ground >= 3; }).map((k) => [k, 0]), gSlope, low, climb, car);
const roadH = (k) => Math.min(upVal.get(k) ?? 0, gVal.get(k) ?? Infinity);
// 2. Les chemins : ils descendent de leurs passerelles et rejoignent chaque route à la hauteur de celle-ci.
const footUp = relax([...verts].map(([k, v]) => [k, v.road ? roadH(k) : v.foot]).filter((q) => q[1] > 0), slope, high, down, foot);
const footMax = relax([...verts].filter(([, v]) => v.road && v.adj.some((q) => q[2].c >= 7)).map(([k]) => [k, roadH(k)]), gSlope, low, climb, foot);
const heightAt = (p) => { const k = vkey(p); return verts.get(k)?.road ? roadH(k) : Math.min(footUp.get(k) ?? 0, footMax.get(k) ?? Infinity); };
log(up, 'ponts surélevés,', upVal.size, 'points de route et', footUp.size, 'de chemin en hauteur');

// Une passerelle se pose sur le trottoir : elle reste à la hauteur de la route sur toute la demi-chaussée, puis monte.
function landing(p, h) {
  const P = [], H = []; const put = (i, j) => { const v = verts.get(vkey(p[i])); if (!v?.road || h[j] - h[i] < 0.3) return null; const l = dist(p[i], p[j]), d = Math.min(v.w / 2 + 1.2, l * 0.6); if (l < 1) return null; return [[p[i][0] + ((p[j][0] - p[i][0]) * d) / l, p[i][1] + ((p[j][1] - p[i][1]) * d) / l], h[i]]; };
  for (let i = 0; i < p.length; i++) { if (i) { const q = put(i, i - 1); if (q) { P.push(q[0]); H.push(q[1]); } } P.push(p[i]); H.push(h[i]); if (i + 1 < p.length) { const q = put(i, i + 1); if (q) { P.push(q[0]); H.push(q[1]); } } }
  return [P, H];
}

// Nos chaussées sont parfois plus larges que les vraies : un escalier posé juste au bord y mordrait. Son pied est poussé sur le trottoir.
let pushed = 0;
function aside(p, h) {
  const inRoad = (x, y) => { let b = null; for (const [o, a, c] of segGrid.query([x - 16, y - 16, x + 16, y + 16])) { if (o.c > 5 || o.bridge) continue; const d = segDist(x, y, a, c), k = o.w / 2 - d[0]; if (k > 0.4 && (!b || k > b.k)) b = { k, d, o }; } return b; };
  { /* escalier en biais : des points intermédiaires là où il passe bas au-dessus de la chaussée */ const Q = [p[0]], K = [h[0]]; for (let i = 1; i < p.length; i++) { const l = dist(p[i - 1], p[i]), n = Math.floor(l / 1.4); for (let j = 1; j < n; j++) { const t = j / n, x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, y = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, z = h[i - 1] + (h[i] - h[i - 1]) * t; if (z > 0.2 && z < 3.4 && inRoad(x, y)) { Q.push([x, y]); K.push(z); } } Q.push(p[i]); K.push(h[i]); } p = Q; h = K; }
  const P = p.map((q) => q.slice()); let moved = false;
  for (let i = 0; i < p.length; i++) {
    if (h[i] > 3.4 || verts.get(vkey(p[i]))?.road || (h[i] < 0.15 && !(h[i - 1] > 0.3 || h[i + 1] > 0.3))) continue; const b = inRoad(P[i][0], P[i][1]); if (!b || b.d[0] < 0.3) continue;
    const g = b.k + 1.7, x = P[i][0] + ((P[i][0] - b.d[1]) / b.d[0]) * g, y = P[i][1] + ((P[i][1] - b.d[2]) / b.d[0]) * g; if (g > 9 || inRoad(x, y)) continue; P[i] = [x, y]; moved = true;
  }
  const H = h.map((z, i) => (z > 0 && z < 1.3 && !verts.get(vkey(p[i]))?.road && inRoad(P[i][0], P[i][1]) ? 0 : z)); /* trop bas pour enjamber : la rampe touche la chaussée */
  if (moved) pushed++; return [moved ? P : p, H];
}

// Découpage en tronçons entre carrefours.
const deg = new Map();
for (const r of roads) if (r.c <= 7) r.p.forEach((p, i) => { const k = vkey(p); let d = deg.get(k); if (!d) deg.set(k, (d = [])); d.push([r, i]); });
const nodeId = new Map(); const nid = (k) => { let i = nodeId.get(k); if (i === undefined) nodeId.set(k, (i = nodeId.size)); return i; };
const edges = [];
for (const r of roads) {
  let s = 0;
  for (let i = 1; i < r.p.length; i++) {
    const k = vkey(r.p[i]); const last = i === r.p.length - 1;
    const junction = r.c <= 7 && (deg.get(k)?.length ?? 0) > 1;
    if (!last && !junction) continue;
    let p = r.p.slice(s, i + 1), h = p.map(heightAt); if (r.c >= 7 && Math.max(...h) > 0.15) [p, h] = aside(...landing(p, h));
    edges.push({ id: edges.length, r, p, h, el: Math.max(...h) > 0.15, a: nid(vkey(p[0])), b: nid(k), ka: vkey(r.p[s]), kb: k, name: nameId(r.name) });
    s = i;
  }
}
const atNode = new Map();
for (const e of edges) if (e.r.c <= 6) for (const k of [e.ka, e.kb]) { let l = atNode.get(k); if (!l) atNode.set(k, (l = [])); l.push(e); }
log(edges.length, 'tronçons', edges.filter((e) => e.el && e.r.c <= 6).length, 'routiers en hauteur,', edges.filter((e) => e.el && e.r.c >= 7).length, 'piétons en hauteur,', pushed, 'pieds de passerelle écartés');

// ───────────── Nœuds routiers : feux, passages, arrêts ─────────────
const nodes = await load('nodes');
const sigGrid = new Grid(40), crossAt = new Map();
for (const n of nodes) { if (n.k === 'traffic_signals') sigGrid.add([n.p[0], n.p[1], n.p[0], n.p[1]], n); if (n.k === 'crossing') crossAt.set(vkey(n.p), n); }
const nearSignal = (p, d) => { for (const n of sigGrid.query([p[0] - d, p[1] - d, p[0] + d, p[1] + d])) if (dist(n.p, p) < d) return n; return null; };

// ───────────── Marquages, lampadaires, voitures garées ─────────────
let noMarks = false; // les tabliers en hauteur reçoivent leurs marquages dans le jeu
const mark = (q, t) => { if (noMarks) return; const x = (q[0][0] + q[2][0]) / 2, y = (q[0][1] + q[2][1]) / 2; cellOf(x, y).marks.push([t, ...q.flat()]); };
const bar = (L, s0, s1, d, w, t) => { if (s1 - s0 < 0.05) return; const a = L.off(s0, d - w / 2), b = L.off(s0, d + w / 2), c = L.off(s1, d + w / 2), e = L.off(s1, d - w / 2); mark([[a[0], a[1]], [b[0], b[1]], [c[0], c[1]], [e[0], e[1]]], t); };
const dashes = (L, s0, s1, d, w, on, off, t) => { for (let s = s0; s < s1; s += on + off) bar(L, s, Math.min(s + on, s1), d, w, t); };
const solid = (L, s0, s1, d, w, t) => dashes(L, s0, s1, d, w, 4, 0, t);
const prop = (k, x, y, a, v = 0) => cellOf(x, y).props.push([k, x, y, a, v]);
function arrow(L, s, d, kind) { // s = pointe, kind : s, l, r
  const P = (ds, dd) => { const q = L.off(s + ds, d + dd); return [q[0], q[1]]; };
  if (kind.includes('s') || kind === '') { mark([P(-4.6, -0.09), P(-4.6, 0.09), P(-1.5, 0.09), P(-1.5, -0.09)], 0); mark([P(-1.5, -0.38), P(-1.5, 0.38), P(0, 0.02), P(0, -0.02)], 0); }
  for (const [c, g] of [['l', -1], ['r', 1]]) if (kind.includes(c)) {
    if (!kind.includes('s')) mark([P(-4.6, -0.09), P(-4.6, 0.09), P(-1.9, 0.09), P(-1.9, -0.09)], 0);
    mark([P(-2.1, 0), P(-1.9, 0), P(-1.6, g * 0.55), P(-1.8, g * 0.55)], 0);
    mark([P(-2.1, g * 0.5), P(-1.3, g * 0.5), P(-1.68, g * 1.15), P(-1.72, g * 1.15)], 0);
  }
}
for (const e of edges) {
  const { r } = e; if (r.c > 6) continue;
  noMarks = e.el; const L = new Line(e.p); e.L = L;
  const trim = [e.ka, e.kb].map((k, side) => {
    const others = (atNode.get(k) ?? []).filter((o) => o !== e && o.r.c <= 5 && o.el === e.el);
    if (!others.length) return 0;
    const dirE = side ? L.at(L.len) : L.at(0); const de = side ? [-dirE[2], -dirE[3]] : [dirE[2], dirE[3]];
    let t = 0;
    for (const o of others) {
      const ol = o.ka === k ? [o.p[0], o.p[1]] : [o.p.at(-1), o.p.at(-2)]; const l = dist(...ol) || 1;
      const dot = ((ol[1][0] - ol[0][0]) / l) * de[0] + ((ol[1][1] - ol[0][1]) / l) * de[1];
      if (dot < -0.8 && others.length === 1) continue;
      if (o.r.c > r.c + 1 || Math.abs(dot) > 0.93) continue;
      t = Math.max(t, o.r.w / 2 / Math.max(0.5, Math.sqrt(1 - dot * dot)) + 1.2);
    }
    return t;
  });
  e.trim = trim;
  const cross = []; e.p.forEach((p, i) => { const n = crossAt.get(vkey(p)); if (n && r.c <= 5) cross.push([L.c[i], n]); });
  let s0 = trim[0], s1 = L.len - trim[1];
  const sigEnd = trim[1] && nearSignal(e.p.at(-1), 32), sigStart = trim[0] && nearSignal(e.p[0], 32);
  const half = r.w / 2;
  if (!e.el) for (const [s, n] of cross) {
    const sig = nearSignal(n.p, 14) || /signal/.test(n.s ?? '');
    if (sig) { for (const g of [-1.6, 1.6]) for (let d = -half + 0.4; d < half - 0.3; d += 0.9) bar(L, s + g - 0.1, s + g + 0.1, d + 0.25, 0.5, 0); }
    else if (r.c >= 4 || r.c <= 5) { for (let d = -half + 0.5; d < half - 0.3; d += 1.1) bar(L, Math.max(0, s - 1.7), Math.min(L.len, s + 1.7), d + 0.27, 0.55, 0); }
    if (s < L.len / 2 && s - s0 < 25) s0 = Math.max(s0, s + 2.6); else if (s1 - s < 25) s1 = Math.min(s1, s - 2.6);
    for (const g of [-1, 1]) { const q = L.off(s, g * (half + 0.6)); if (sig) prop(PROP.signal, q[0], q[1], Math.atan2(q[3], q[2]) + (g > 0 ? Math.PI : 0), 1); }
  }
  e.s0 = s0; e.s1 = s1;
  if (r.c <= 5 && s1 - s0 > 3) {
    const n = Math.max(1, r.lanes), usable = r.w - (r.c <= 4 ? 0.8 : 0.4), lw = usable / n;
    const fwd = r.one ? n : Math.ceil(n / 2);
    const y = (i) => -usable / 2 + i * lw; // conduite à gauche : les voies aller sont à gauche
    for (let i = 1; i < n; i++) {
      if (!r.one && i === fwd) { if (n >= 4) { solid(L, s0, s1, y(i) - 0.12, 0.1, 0); solid(L, s0, s1, y(i) + 0.12, 0.1, 0); } else dashes(L, s0, s1, y(i), 0.1, 2.75, 5.5, 0); }
      else { const near = Math.min(18, (s1 - s0) * 0.35); if (sigEnd || trim[1]) { dashes(L, s0, s1 - near, y(i), 0.1, 2.75, 2.75, 0); solid(L, s1 - near, s1, y(i), 0.1, 0); } else dashes(L, s0, s1, y(i), 0.1, 2.75, 2.75, 0); }
    }
    if (r.c <= 1) for (const g of [-1, 1]) solid(L, s0, s1, g * (usable / 2 + 0.05), 0.12, 0);
    if (r.c >= 1 && r.c <= 5 && !r.link) {
      const turn = (r.turn ?? '').split('|');
      const stop = (at, dir, i0, i1) => { for (let i = i0; i < i1; i++) bar(L, at - 0.15, at + 0.15, y(i) + lw / 2, lw - 0.1, 0); void dir; };
      if (trim[1] > 2 && s1 - s0 > 14) { stop(s1 - 0.2, 1, 0, fwd); if (r.c <= 4 || sigEnd) for (let i = 0; i < fwd && r.c <= 4; i++) { const k = turn[i] ? (/left/.test(turn[i]) ? 'l' : '') + (/through/.test(turn[i]) ? 's' : '') + (/right/.test(turn[i]) ? 'r' : '') : 's'; arrow(L, s1 - 6, y(i) + lw / 2, k); } }
      if (!r.one && trim[0] > 2 && s1 - s0 > 14) stop(s0 + 0.2, -1, fwd, n);
      if (sigEnd && !e.el) for (const g of [-1, 1]) { const q = L.off(Math.min(L.len, s1 + 1), g * (half + 0.7)); prop(PROP.signal, q[0], q[1], Math.atan2(q[3], q[2]) + Math.PI, r.c <= 3 && g < 0 ? 2 : 0); }
    }
  }
  // Lampadaires : hauts et espacés sur les grands axes, plus bas dans les rues.
  if (r.svc !== 'parking_aisle' && r.svc !== 'driveway' && L.len > 8) {
    const gap = r.c <= 1 ? 38 : r.c <= 4 ? 30 : 26; const both = r.w > 13;
    for (let s = Math.max(4, gap * 0.5 * hash(e.id)), i = 0; s < L.len - 3; s += gap, i++) for (const g of both ? [-1, 1] : [i % 2 ? -1 : 1]) {
      const q = L.off(s, g * (half + 0.75)); const z = e.el ? interp(e, L, s) : 0;
      prop(r.c <= 3 ? PROP.lampHigh : PROP.lamp, q[0], q[1], Math.atan2(g * q[2], -g * q[3]), z);
    }
  }
  // Stationnement le long des rues calmes : un seul côté, avec des trous.
  if (!e.el && (r.c === 5 || (r.c === 4 && r.lanes <= 2)) && !r.link && L.len > 24) {
    for (let s = trim[0] + 7; s < L.len - trim[1] - 7; s += 6.1) {
      const h = hash(e.id * 131 + Math.floor(s)); if (h > 0.5 || cross.some(([c]) => Math.abs(c - s) < 9)) continue;
      const q = L.off(s, -(half - 1.05)); cellOf(q[0], q[1]).parked.push([q[0], q[1], Math.atan2(q[3], q[2]), Math.floor(h * 2000)]);
    }
  }
}
function interp(e, L, s) { let i = 1; while (i < e.p.length - 1 && L.c[i] < s) i++; const t = (s - L.c[i - 1]) / (L.c[i] - L.c[i - 1] || 1); return e.h[i - 1] * (1 - t) + e.h[i] * t; }

for (const e of edges) {
  const bb = bboxOf(e.p);
  const rec = { id: e.id, c: e.r.c, w: e.r.w, l: e.r.lanes, o: e.r.one, k: e.r.link ? 1 : 0, n: e.name, a: e.a, b: e.b, p: e.p, ...(e.el ? { h: e.h } : {}), ...(e.r.covered ? { v: 1 } : {}), ...(e.r.steps ? { st: 1 } : {}), sv: e.r.svc === 'parking_aisle' ? 1 : e.r.alley ? 2 : 0 };
  forCells(bb, (c) => c.edges.push(rec));
  // tronçons au sol pour les polygones de chaussée (les parties hautes deviennent des tabliers)
  let run = [];
  const flush = () => { if (run.length > 1) { const o = { c: e.r.c, w: e.r.w, p: run, sw: e.r.sw, sv: rec.sv, st: rec.st }; forCells(bboxOf(run), (c) => c.roads.push(o), 14); } run = []; };
  e.p.forEach((p, i) => { if (e.h[i] < 0.12) run.push(p); else { if (run.length) run.push(p); flush(); if (i + 1 < e.p.length && e.h[i + 1] < 0.12) run.push(p); } });
  flush();
}
for (const n of nodes) if (n.k === 'bus_stop') {
  let best = null; for (const [r, a, b] of segGrid.query([n.p[0] - 20, n.p[1] - 20, n.p[0] + 20, n.p[1] + 20])) { if (r.c > 5 || r.bridge) continue; const d = segDist(n.p[0], n.p[1], a, b); if (!best || d[0] < best.d) best = { d: d[0], x: d[1], y: d[2], r }; }
  if (best && best.d > 0.5) { const l = best.d, ux = (n.p[0] - best.x) / l, uy = (n.p[1] - best.y) / l; const k = best.r.w / 2 + 2.3; prop(PROP.busstop, best.x + ux * k, best.y + uy * k, Math.atan2(-uy, -ux), nameId(n.n)); }
}
for (const p of await load('props')) prop({ bench: PROP.bench, waste_basket: PROP.bin, fire_hydrant: PROP.hydrant, post_box: PROP.post, bicycle_parking: PROP.bike }[p.k] ?? PROP.bin, p.p[0], p.p[1], hash(p.p[0] * 100) * 6.28);

// ───────────── Bâtiments ─────────────
const rawB = await load('buildings');
const CIVIC = /museum|gallery|city hall|parliament|supreme court|fullerton|raffles hotel|victoria (theatre|concert|memorial)|arts house|old hill street|chijmes|istana|asian civilisations|capitol|convent|stamford house|empress place/i;
const FH = [3.4, 3.9, 2.8, 3.1, 4.0, 3.6, 5.2, 4.6, 3.1, 4.8, 3.0, 5, 4, 3.8, 3.4];
const blds = [], bGrid = new Grid(40);
for (const b of rawB) {
  const outer = b.p[0]; let ar = areaOf(outer); if (Math.abs(ar) < 6) continue;
  const ring = ar < 0 ? outer.slice().reverse() : outer; ar = Math.abs(ar);
  // points quasi alignés ou doublés supprimés
  const p = ring.filter((q, i) => { const a = ring[(i + ring.length - 1) % ring.length], c = ring[(i + 1) % ring.length]; return dist(a, q) > 0.15 && Math.abs((q[0] - a[0]) * (c[1] - a[1]) - (q[1] - a[1]) * (c[0] - a[0])) / (dist(a, c) || 1) > 0.06; });
  if (p.length < 3) continue;
  if (num(b.t.layer) < 0 || num(b.t['building:levels']) < 0 || num(b.t.height) < 0 || b.t.location === 'underground' || b.t.building === 'proposed') continue;
  const o = { id: b.id, t: b.t, p, holes: b.p.slice(1).map((h) => (areaOf(h) > 0 ? h.slice().reverse() : h)), ar, c: centroid(p), bb: bboxOf(p), part: !!b.t['building:part'] && !b.t.building, lv: num(b.t['building:levels']) };
  blds.push(o); bGrid.add(o.bb, o);
}
log(blds.length, 'bâtiments lus');
// Parties 3D : l'enveloppe n'est gardée que si ses parties ne la couvrent pas.
for (const b of blds) if (b.part) { const par = bGrid.at(b.c[0], b.c[1]).filter((q) => !q.part && q !== b && inRing(b.c[0], b.c[1], q.p)).sort((x, y) => (x.t.building === 'roof') - (y.t.building === 'roof') || x.ar - y.ar)[0]; if (par) { b.parent = par; par.partArea = (par.partArea ?? 0) + (num(b.t['building:min_level']) || num(b.t.min_height) ? b.ar * 0.3 : b.ar); } }
const live = blds.filter((b) => !(b.partArea > b.ar * 0.5));
const kindOf = (b) => {
  const t = { ...(b.parent?.t ?? {}), ...b.t }; const v = b.parent?.t.building ?? t.building ?? 'yes'; const lv = b.lv || b.parent?.lv || 0; const h = num(t.height); const tall = lv || h / 3.5;
  if (b.t.building === 'roof' || t['building:part'] === 'roof' || t.amenity === 'shelter' || (b.parent?.t.building === 'roof' && !(b.lv > 3))) return KIND.roof;
  const marina = b.c[0] > 330 && b.c[0] < 1900 && b.c[1] > -900 && b.c[1] < 950; // le front de mer moderne n'a ni maisons ni « shophouses »
  if (v === 'construction') return KIND.construction;
  if (/temple|mosque|church|chapel|shrine|cathedral|synagogue|religious/.test(v) || t.amenity === 'place_of_worship') return KIND.temple;
  if (CIVIC.test(t.name ?? '')) return KIND.colonial;
  if (/theatre|cinema|arts_centre/.test(t.amenity ?? '') && b.ar > 900) return KIND.mall;
  if (t['building:material'] === 'glass' && b.part && num(t.height) - num(t.min_height) > 4) return KIND.glass;
  if (marina && tall < 6 && !/parking/.test(v + t.amenity)) return b.ar > 450 ? KIND.mall : KIND.low;
  if (v === 'parking' || t.amenity === 'parking' || t.parking === 'multi-storey') return KIND.carpark;
  if (t.residential === 'HDB' || t.residential === 'hdb') return tall && tall < 4 ? KIND.low : KIND.hdb;
  if (/condominium/.test(t.residential ?? '')) return KIND.condo;
  if (/industrial|warehouse|factory|hangar|storage/.test(v)) return KIND.industrial;
  if (/school|kindergarten|university|college|hospital|public|civic|dormitory|government|sports/.test(v) || t.amenity === 'school') return tall >= 12 ? KIND.office : KIND.school;
  const pa = paAt(b.c[0], b.c[1]); b.pa = pa; const W = Math.min(b.bb[2] - b.bb[0], b.bb[3] - b.bb[1]);
  if (/house|terrace|detached|bungalow|villa/.test(v) && (!SHOP_PA.has(pa) || /detached|bungalow/.test(v))) return KIND.house;
  if (b.ar < 620 && (!tall || tall <= 5.5) && SHOP_PA.has(pa) && !/office|hotel|train|transport/.test(v)) return b.t['roof:shape'] === 'flat' && b.ar > 420 ? KIND.low : KIND.shophouse;
  if (/apartments|residential/.test(v)) return tall >= 5 || b.ar > 300 ? (tall >= 5 && !t.name && !URBAN_PA.has(pa) ? KIND.hdb : KIND.condo) : KIND.house;
  if (tall >= 14 && (/commercial|office|yes|retail|hotel/.test(v))) return t['building:material'] === 'concrete' || (v === 'hotel' && hash(b.id) < 0.6) || hash(b.id) < 0.25 ? KIND.office : KIND.glass;
  if (/retail|mall|supermarket|train_station|transportation/.test(v) || t.shop === 'mall') return KIND.mall;
  if (/commercial|office|hotel/.test(v) || tall >= 6) return KIND.office;
  if (b.ar < 420 && W < 30 && !URBAN_PA.has(pa)) return KIND.house;
  if (b.ar > 2500 && !tall && /Tuas|Boon Lay|Jurong|Pioneer|Sungei Kadut|Changi/.test(pa)) return KIND.industrial;
  return KIND.low;
};
const COL = { white: 'ffffff', grey: '9a9a9a', gray: '9a9a9a', black: '303236', red: 'a8483a', brown: '8a6248', beige: 'd8c8a8', yellow: 'e2c25e', blue: '5b83ad', green: '6d9a72', orange: 'd98a4a', maroon: '7a3230', silver: 'b9bdc1', pink: 'dfa9a9', cream: 'f1e6c8', tan: 'cbb389', darkgrey: '5a5c60', darkgray: '5a5c60', lightgrey: 'c9cbcd', lightgray: 'c9cbcd', teal: '8aa3a4' };
const color = (v) => { if (!v) return 0; const s = v.trim().toLowerCase().split(';')[0]; const h = s[0] === '#' ? s.slice(1) : COL[s.replace(/[ _]/g, '')]; if (!h) return 0; const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; const n = parseInt(f, 16); return Number.isFinite(n) ? n + 1 : 0; };
const ROOF = { flat: 0, gabled: 1, hipped: 2, pyramidal: 3, skillion: 4, round: 5, dome: 6, mansard: 2, gambrel: 1, saltbox: 1, equal_hipped: 2, side_hipped: 2, onion: 6, cone: 3 };
for (const b of live) {
  const t = b.t; b.k = kindOf(b); const fh = FH[b.k];
  const block = hash(Math.round(b.c[0] / 70) * 7919 + Math.round(b.c[1] / 70));
  let lv = b.lv; if (!lv && !num(t.height)) lv = b.k === KIND.shophouse ? (block < 0.62 ? 2 : 3) : b.k === KIND.house ? 2 : b.k === KIND.hdb ? 11 + Math.floor(hash(b.id) * 4) : b.k === KIND.condo ? (b.ar > 280 ? 8 + Math.floor(block * 9) : 4) : b.k === KIND.office ? 5 + Math.floor(block * 5) : b.k === KIND.industrial ? 2 + Math.floor(block * 2) : b.k === KIND.carpark ? 5 : b.k === KIND.school ? 4 : b.k === KIND.mall ? 3 : b.k === KIND.roof || b.k === KIND.temple ? 1 : b.ar < 60 ? 1 : 2 + Math.floor(block * 2);
  b.h = num(t.height) || lv * fh + (b.k === KIND.hdb ? 1.4 : b.k === KIND.temple ? 4 : 0.6);
  b.mh = num(t.min_height) || num(t['building:min_level']) * fh; b.h = Math.max(2.2, b.h); b.mh = Math.max(0, b.mh); if (b.mh >= b.h - 0.5) b.mh = Math.max(0, b.h - 3);
  b.lv = lv || Math.max(1, Math.round((b.h - b.mh) / fh));
  b.rs = t['roof:shape'] in ROOF ? ROOF[t['roof:shape']] : b.k === KIND.shophouse || (b.k === KIND.house) ? (b.k === KIND.house ? 2 : 1) : 0;
  b.rh = num(t['roof:height']);
  b.col = color(t['building:colour'] ?? b.parent?.t['building:colour']); b.rc = color(t['roof:colour'] ?? b.parent?.t['roof:colour']);
}
log('types :', Object.entries(KIND).map(([n, k]) => `${n} ${live.filter((b) => b.k === k).length}`).join(', '));
// Volumes saisis deux fois (enveloppe et parties, chantier et bâtiment fini) : un seul est gardé, une tour posée sur un socle commence au toit du socle.
const within = (b, x, y) => inRing(x, y, b.p) && !b.holes.some((h) => inRing(x, y, h)); const liveSet = new Set(live); let dropped = 0, lifted = 0;
for (const a of [...live].sort((x, y) => x.ar - y.ar)) {
  if (a.k === KIND.roof || !liveSet.has(a)) continue; const pts = []; const [x0, y0, x1, y1] = a.bb; for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const x = x0 + ((i + 0.5) / 9) * (x1 - x0), y = y0 + ((j + 0.5) / 9) * (y1 - y0); if (within(a, x, y)) pts.push([x, y]); } if (pts.length < 4) continue;
  const hit = new Map(); for (const [x, y] of pts) for (const q of bGrid.at(x, y)) if (q !== a && liveSet.has(q) && q.k !== KIND.roof && within(q, x, y)) hit.set(q, (hit.get(q) ?? 0) + 1);
  for (const [b, n] of hit) {
    const f = n / pts.length; if (f < 0.6 || !liveSet.has(a) || !liveSet.has(b) || Math.min(a.h, b.h) - Math.max(a.mh, b.mh) < 0.8) continue;
    if (b.k === KIND.construction && a.k !== KIND.construction && f > 0.8 && a.ar > b.ar * 0.7) { liveSet.delete(b); dropped++; continue; }
    if (a.h <= b.h + 1.5 && a.mh >= b.mh - 1.5) { liveSet.delete(a); dropped++; break; }
    if (a.h > b.h && f >= 0.9) { const k = (a.h - b.h) / (a.h - a.mh); a.lv = Math.max(1, Math.round(a.lv * Math.min(1, k))); a.mh = Math.max(a.mh, b.h); lifted++; } else if (a.h <= b.h && b.mh > a.mh + 2) { a.lv = Math.max(1, Math.round((a.lv * (b.mh - a.mh)) / (a.h - a.mh))); a.h = b.mh; }
  }
}
for (let i = live.length - 1; i >= 0; i--) if (!liveSet.has(live[i])) live.splice(i, 1); log(dropped, 'volumes en double retirés,', lifted, 'tours posées sur leur socle');
// Murs mitoyens et côté rue.
for (const b of live) {
  const n = b.p.length; b.nb = new Array(n).fill(0); b.fr = 0; const cand = [];
  for (let i = 0; i < n; i++) {
    const a = b.p[i], c = b.p[(i + 1) % n], l = dist(a, c); if (l < 0.6) continue;
    const ox = (c[1] - a[1]) / l, oy = -(c[0] - a[0]) / l; let hits = 0, hh = 1e9;
    { let twin = 0; const near = new Map(); for (const f of [0.15, 0.5, 0.85]) { const px = a[0] + (c[0] - a[0]) * f, py = a[1] + (c[1] - a[1]) * f; for (const q of bGrid.at(px, py)) if (q !== b && liveSet.has(q) && q.k !== KIND.roof && (q.h > b.h + 0.01 || (q.h > b.h - 0.01 && q.id > b.id)) && q.mh <= b.mh + 0.5 && within(q, px - ox * 0.25, py - oy * 0.25) && !within(q, px + ox * 0.25, py + oy * 0.25)) near.set(q, (near.get(q) ?? 0) + 1); } for (const n2 of near.values()) twin = Math.max(twin, n2); if (twin >= 2) { b.nb[i] = Math.ceil(b.h * 10) + 1; continue; } } // même plan, même côté : le mur du plus haut suffit
    for (const f of [0.2, 0.5, 0.8]) { const x = a[0] + (c[0] - a[0]) * f + ox * 0.6, y = a[1] + (c[1] - a[1]) * f + oy * 0.6; for (const q of bGrid.at(x, y)) if (q !== b && liveSet.has(q) && !q.mh && q.k !== KIND.roof && inRing(x, y, q.p)) { hits++; hh = Math.min(hh, q.h); break; } }
    if (hits >= 2) { b.nb[i] = Math.round(hh * 10); continue; }
    if (l < 2.5) continue;
    const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2; let bd = null;
    for (const [r, s, e] of segGrid.query([mx - 28, my - 28, mx + 28, my + 28])) { if (r.bridge || r.c === 0 || (r.c > 7) || r.svc === 'parking_aisle') continue; const d = segDist(mx, my, s, e); if (d[0] > 32 || d[0] < 0.1) continue; const dot = ((d[1] - mx) * ox + (d[2] - my) * oy) / d[0]; if (dot < 0.6) continue; const cost = d[0] - r.w / 2 + (r.c === 6 ? 14 : 0); if (!bd || cost < bd) bd = cost; }
    if (bd !== null) cand.push([bd, i]);
  }
  cand.sort((x, y) => x[0] - y[0]);
  for (const [d, i] of cand) if (d < cand[0][0] + 4 && i < 30) b.fr |= 1 << i;
}
log('murs mitoyens et façades sur rue calculés');
const cm = (v) => Math.round(v * 100);
for (const b of live) {
  const cx = Math.floor(b.c[0] / CELL), cy = Math.floor(b.c[1] / CELL); const c = cellAt(cx, cy); const ox = (cx + 0.5) * CELL, oy = (cy + 0.5) * CELL;
  const rec = [b.id % 2147483647, b.k, cm(b.h), cm(b.mh), b.lv, b.rs, cm(b.rh), b.col, b.rc, nameId(b.k === KIND.hdb ? (b.t['addr:housenumber'] ?? b.parent?.t['addr:housenumber'] ?? b.t.name) : (b.t.name ?? b.parent?.t.name)), b.fr, b.p.flatMap(([x, y]) => [cm(x - ox), cm(y - oy)]), b.nb.some((v) => v) ? b.nb : 0];
  if (b.holes.length) rec.push(b.holes.map((h) => h.flatMap(([x, y]) => [cm(x - ox), cm(y - oy)])));
  c.blds.push(rec);
  if (b.mh < 2 && b.k !== KIND.roof) forCells(b.bb, (q) => q.bldPolys.push([b.k, b.p]), 6);
}

// ───────────── Sols, eau, arbres, commerces ─────────────
const areaKind = (t) => {
  if (t.waterway || t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.leisure === 'marina') return t.leisure === 'marina' ? -1 : G.water;
  if (t.leisure === 'swimming_pool') return G.pool;
  if (t.leisure === 'pitch') return /tennis|basketball|futsal|multi|badminton|netball|volleyball/.test(t.sport ?? '') ? G.court : G.pitch;
  if (t.leisure === 'track') return G.track;
  if (t.leisure === 'playground' || t.leisure === 'fitness_station') return G.court;
  if (t.natural === 'beach' || t.natural === 'sand') return G.sand;
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub' || t.natural === 'wetland') return G.forest;
  if (t.amenity === 'parking') return G.service;
  if (t.place === 'square' || t.highway === 'pedestrian' || t.highway === 'footway' || t['area:highway'] || t.man_made === 'pier') return G.plaza;
  if (t.landuse === 'construction' || t.landuse === 'brownfield') return G.dirt;
  if (/park|garden|golf|nature|common|dog/.test(t.leisure ?? '') || /grass|recreation|village|cemetery|meadow|flowerbed|orchard|farmland|nursery/.test(t.landuse ?? '') || t.natural === 'grassland' || t.natural === 'shrubbery') return G.park;
  if (/commercial|retail/.test(t.landuse ?? '')) return G.paved;
  return -1;
};
const farAreas = [];
for (const a of await load('areas')) { if (num(a.t.layer) < 0 && !a.t.natural) continue; const k = areaKind(a.t); if (k < 0) continue; const o = { k, p: a.p }; farAreas.push(o); forCells(bboxOf(a.p[0]), (c) => c.areas.push(o), 2); }
const ckey = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
const cw = await load('coast'), land = [], johor = [];
{ // Chaînes orientées (terre à gauche). L'île principale s'ouvre de 800 m au bord de l'extrait : on la referme.
  const open = new Map(cw.filter((w) => ckey(w[0]) !== ckey(w.at(-1))).map((w) => [ckey(w[0]), w])); const ends = new Set([...open.values()].map((w) => ckey(w.at(-1))));
  for (const w of cw) if (ckey(w[0]) === ckey(w.at(-1))) land.push(w.slice(0, -1));
  const chain = (k) => { const r = []; let w; while ((w = open.get(k))) { open.delete(k); r.push(...w.slice(r.length ? 1 : 0)); k = ckey(w.at(-1)); } return r; };
  for (const k of [...open.keys()]) if (!ends.has(k)) { const r = chain(k); if (dist(r[0], r.at(-1)) < 2000) land.push(r); else johor.push([...r, [r.at(-1)[0], 34000], [r[0][0], 34000]]); }
  for (const k of [...open.keys()]) { const r = chain(k); if (r.length > 3) land.push(r.slice(0, -1)); }
}
log('littoral :', land.length, 'îles, la plus grande', (Math.max(...land.map((r) => Math.abs(areaOf(r)))) / 1e6).toFixed(0), 'km²');
for (const r of land) { const bb = bboxOf(r); if (bb[2] - bb[0] < 90000) forCells(bb, (c) => (c.land ??= []).push(r)); }
for (const t of await load('trees')) cellOf(t[0], t[1]).trees.push(t);
for (const p of await load('poi')) cellOf(p.p[0], p.p[1]).poi.push([nameId(p.n), p.p[0], p.p[1], p.k, p.s, num(p.lv)]);
for (const b of await load('barriers')) forCells(bboxOf(b.p), (c) => c.barriers.push([b.t.barrier ?? 'tree_row', num(b.t.height), b.p]));
for (const r of rails) { const el = r.t.bridge || num(r.t.layer) > 0; if (!el) continue; const o = { p: r.p, n: nameId(r.t.name) }; forCells(bboxOf(r.p), (c) => (c.rail ??= []).push(o)); }

// ───────────── Ville lointaine ─────────────
const tiles = new Map(); const c565 = (c) => (c ? ((((c - 1) >> 19) & 31) << 11) | ((((c - 1) >> 10) & 63) << 5) | (((c - 1) >> 3) & 31) || 1 : 0);
for (const b of live) {
  if (b.h < 4 && b.ar < 80) continue;
  const tx = Math.floor(b.c[0] / TILE), ty = Math.floor(b.c[1] / TILE); const k = `${tx}_${ty}`; let t = tiles.get(k); if (!t) tiles.set(k, (t = { x: tx, y: ty, m: [], v: [] }));
  let p = b.p; // simplification : on retire les sommets qui changent le contour de moins de 1,2 m
  for (let changed = true; changed && p.length > 4;) { changed = false; for (let i = 0; i < p.length && p.length > 4; i++) { const a = p[(i + p.length - 1) % p.length], c = p[(i + 1) % p.length]; const d = Math.abs((p[i][0] - a[0]) * (c[1] - a[1]) - (p[i][1] - a[1]) * (c[0] - a[0])) / (dist(a, c) || 1); if (d < 1.2) { p = p.filter((_, j) => j !== i); changed = true; } } }
  t.m.push(b.k, Math.min(255, p.length), Math.max(1, Math.min(255, b.lv)), b.rs, Math.max(0, cm(b.h) / 10 | 0), Math.max(0, cm(b.mh) / 10 | 0), c565(b.col), b.id % 60000, c565(b.rc), nameId(b.t.name ?? b.parent?.t.name) & 65535);
  for (const [x, y] of p.slice(0, 255)) t.v.push(Math.round((x - (tx + 0.5) * TILE) * 10), Math.round((y - (ty + 0.5) * TILE) * 10));
}
const clampI = (a) => Int16Array.from(a, (v) => Math.max(-32768, Math.min(32767, v)));
const tList = [...tiles.values()]; const far = {}; tList.forEach((t, i) => { far[`m${i}`] = Uint16Array.from(t.m); far[`v${i}`] = clampI(t.v); });
await writeFile(path.join(OUT, 'far.bin'), encodePack({ tiles: tList.map((t) => [t.x, t.y]) }, far));
log('ville lointaine :', tList.length, 'tuiles');

// Données pour la carte peinte (sol lointain et carte de l'interface).
await writeFile(path.join(ROOT, 'data/web/raw/paint.json'), JSON.stringify({ land, johor, areas: farAreas.filter((a) => Math.abs(areaOf(a.p[0])) > 250), roads: roads.filter((r) => r.c <= 5 || (r.c === 6 && r.p.length > 3)).map((r) => [r.c, r.w, r.p, r.name ?? '']), blds: live.filter((b) => b.ar > 60).map((b) => [b.k, Math.round(b.h), b.p, b.rc]) }));

// ───────────── Cellules (en parallèle) ─────────────
let list = [...cells.values()].filter((c) => c.land?.length || c.edges.length || c.blds.length);
if (box) list = list.filter((c) => (c.cx + 1) * CELL > box[0] && c.cx * CELL < box[2] && (c.cy + 1) * CELL > box[1] && c.cy * CELL < box[3]);
for (const c of list) c.urban = URBAN_PA.has(paAt((c.cx + 0.5) * CELL, (c.cy + 0.5) * CELL));
log(list.length, 'cellules à construire');
let next = 0, done = 0, bytes = 0; const written = [];
await Promise.all(Array.from({ length: Math.min(10, os.cpus().length - 2) }, () => new Promise((res, rej) => {
  const w = new Worker(new URL('./cell-worker.mjs', import.meta.url), { workerData: { out: OUT } });
  const feed = () => { if (next < list.length) w.postMessage(list[next++]); else { w.postMessage(null); res(); } };
  w.on('message', (m) => { if (m.err) console.log('  cellule', m.key, m.err); else { bytes += m.bytes; written.push(m.key); } if (++done % 1000 === 0) log(done, 'cellules', (bytes / 1e6).toFixed(0), 'Mo'); feed(); });
  w.on('error', rej); feed();
})));
if (!box) await writeFile(path.join(OUT, 'index.json'), JSON.stringify({ cell: CELL, cells: written, names }));
else { const idx = JSON.parse(await readFile(path.join(OUT, 'index.json'), 'utf8').catch(() => '{"cells":[]}')); await writeFile(path.join(OUT, 'index.json'), JSON.stringify({ cell: CELL, cells: [...new Set([...idx.cells, ...written])], names })); }
log('terminé :', written.length, 'cellules,', (bytes / 1e6).toFixed(0), 'Mo');
process.exit(0);
