// Une cellule de 256 m : union des chaussées, trottoirs, sols, eau, bordures, puis écriture du fichier binaire.
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import earcut from 'earcut';
import { Clipper, ClipType, EndType, FillRule, JoinType, PolyTree64 } from 'clipper2-ts';
import { CELL, G, KIND, PROP, hash } from '../src/shared.js';
import { encodePack } from '../src/pack.js';
import { areaOf, bboxOf, dist, inRing } from './lib.mjs';

const S = 100, NZ = FillRule.NonZero;
const P = (p) => p.map(([x, y]) => ({ x: Math.round(x * S), y: Math.round(y * S) }));
const union = (a) => (a.length ? Clipper.union(a, NZ) : []);
const sub = (a, b) => (a.length && b.length ? Clipper.difference(a, b, NZ) : a);
const and = (a, b) => (a.length && b.length ? Clipper.intersect(a, b, NZ) : []);
const grow = (a, d, jt = JoinType.Round) => (a.length ? Clipper.inflatePaths(a, d * S, jt, EndType.Polygon, 2, 8) : []);
const ribbon = (p, w, end = EndType.Round) => Clipper.inflatePaths([P(p)], (w / 2) * S, JoinType.Round, end, 2, 8);
const ccw = (r) => (areaOf(r) < 0 ? r.slice().reverse() : r), cw = (r) => (areaOf(r) > 0 ? r.slice().reverse() : r);
const poly = (p) => [P(ccw(p[0])), ...p.slice(1).map((h) => P(cw(h)))];
const clean = (a, min = 0.4) => a.filter((r) => Math.abs(Clipper.area(r)) > min * S * S);

function build(c) {
  const ox = (c.cx + 0.5) * CELL, oy = (c.cy + 0.5) * CELL, H = CELL / 2;
  const L = (x, y) => [x - ox, y - oy];
  const T = (p) => p.map(([x, y]) => [x - ox, y - oy]);
  const near = (b, m) => b[2] > ox - H - m && b[0] < ox + H + m && b[3] > oy - H - m && b[1] < oy + H + m;
  const rect = [P([[-H, -H], [H, -H], [H, H], [-H, H]])];
  const big = [P([[-H - 20, -H - 20], [H + 20, -H - 20], [H + 20, H + 20], [-H - 20, H + 20]])];

  // Terre et eau
  let land = c.land ? and(big, union(c.land.map((r) => P(ccw(T(r)))))) : [];
  const areas = {}; for (const a of c.areas) (areas[a.k] ??= []).push(...poly(a.p.map(T)));
  for (const k in areas) areas[k] = and(union(areas[k]), big);
  if (areas[G.water]) land = sub(land, areas[G.water]);

  // Chaussées. Fermeture (gonfler puis dégonfler) pour arrondir les angles de carrefour comme de vraies bordures.
  const main = [], serv = [], foot = [], plazaR = [];
  for (const r of c.roads) {
    if (r.p.length < 2) continue; const p = T(r.p);
    if (r.c <= 5) main.push(...ribbon(p, r.w)); else if (r.c === 6) serv.push(...ribbon(p, r.w, EndType.Butt)); else if (r.c === 7) plazaR.push(...ribbon(p, r.w)); else foot.push(...ribbon(p, r.w, EndType.Butt));
  }
  let road = and(union(main), big);
  // Seuls les petits congés d'angle et les fentes minces sont comblés : les terre-pleins centraux restent.
  const close = (a, r) => { const add = sub(grow(grow(a, r), -r), a).filter((g) => { const ar = Math.abs(Clipper.area(g)) / S / S; let per = 0; for (let i = 0; i < g.length; i++) { const q = g[(i + 1) % g.length]; per += Math.hypot(q.x - g[i].x, q.y - g[i].y) / S; } return ar < 14 || ar / (per / 2) < 0.8; }); return add.length ? union([...a, ...add]) : a; };
  road = close(road, 4.5);
  let service = and(union(serv), big);
  let carr = union([...road, ...service]); carr = close(carr, 1.8);
  service = sub(carr, road);
  const onWater = areas[G.water] ?? [];
  // Ponts plats sur l'eau : la chaussée reste, elle recouvre l'eau.
  const bridgeDeck = and(grow(union([...road, ...service, ...union(foot), ...union(plazaR)]), 0.8), onWater);
  const solid = union([...land, ...bridgeDeck]);

  const bld = union(c.bldPolys.map(([, p]) => P(ccw(T(p)))));
  const bldUrban = c.bldPolys.filter(([k]) => k === KIND.shophouse || k === KIND.glass || k === KIND.office || k === KIND.mall || k === KIND.colonial || k === KIND.temple).map(([, p]) => P(ccw(T(p))));
  const bldAny = c.bldPolys.filter(([k]) => k !== KIND.house).map(([, p]) => P(ccw(T(p))));

  const layers = []; let rest = solid;
  const take = (k, polys) => { if (!polys?.length || !rest.length) return; const g = clean(and(rest, polys)); if (g.length) { layers.push([k, g]); rest = clean(sub(rest, g), 0.05); } };
  take(G.road, road); take(G.service, service);
  take(G.pool, areas[G.pool]);
  // Trottoirs : larges et pavés en ville, bande d'herbe puis cheminement ailleurs.
  const sw = main.length ? (c.urban ? union(road.length ? grow(road, 3.4) : []) : sub(grow(road, 3.6), grow(road, 1.7))) : [];
  take(G.plaza, union([...plazaR, ...(areas[G.plaza] ?? [])]));
  take(c.urban ? G.sidewalk : G.path, sw);
  take(G.path, union(foot));
  if (bldUrban.length) take(G.sidewalk, grow(union(bldUrban), c.urban ? 6 : 3.2));
  for (const k of [G.court, G.track, G.pitch, G.sand, G.service, G.dirt]) take(k, areas[k]);
  take(G.forest, areas[G.forest]);
  take(G.park, areas[G.park]);
  if (bldAny.length) take(G.paved, grow(union(bldAny), c.urban ? 7 : 1.6));
  if (areas[G.paved] && c.urban) take(G.paved, areas[G.paved]);
  if (rest.length) layers.push([G.grass, rest]);

  // Triangulation, coordonnées en cm relatives au centre de la cellule.
  const xy = [], ly = [], idx = [];
  const emit = (k, polys) => {
    const tree = new PolyTree64(); Clipper.booleanOpWithPolyTree(ClipType.Intersection, polys, rect, tree, NZ);
    const walk = (node) => {
      for (let i = 0; i < node.count; i++) {
        const o = node.child(i); const flat = [], holes = []; const add = (r) => { for (const q of r) flat.push(q.x, q.y); };
        add(o.poly); for (let j = 0; j < o.count; j++) { const h = o.child(j); holes.push(flat.length / 2); add(h.poly); walk(h); }
        const base = xy.length / 2; const tri = earcut(flat, holes); for (const v of flat) xy.push(v); for (let q = 0; q < flat.length / 2; q++) ly.push(k); for (const t of tri) idx.push(base + t);
      }
    };
    walk(tree);
  };
  for (const [k, g] of layers) emit(k, g);
  const water = sub(rect, solid); const nWater = idx.length; if (water.length) emit(G.water, water);

  // Lignes de bord : bordures de chaussée, quais. On coupe aux limites de la cellule.
  const lines = [], lineK = [], lineN = [];
  const inside = (a, b) => { const m = H * S - 2; return !((Math.abs(a.x) >= m && Math.abs(b.x) >= m && Math.sign(a.x) === Math.sign(b.x)) || (Math.abs(a.y) >= m && Math.abs(b.y) >= m && Math.sign(a.y) === Math.sign(b.y))); };
  const edgeLines = (polys, kind) => {
    for (const r of polys) {
      let run = []; const n = r.length; const flush = () => { if (run.length > 1) { for (const q of run) lines.push(q.x, q.y); lineK.push(kind); lineN.push(run.length); } run = []; };
      let start = 0; for (let i = 0; i < n; i++) if (!inside(r[i], r[(i + 1) % n])) { start = i + 1; break; }
      for (let j = 0; j < n; j++) { const a = r[(start + j) % n], b = r[(start + j + 1) % n]; if (inside(a, b)) { if (!run.length) run.push(a); run.push(b); } else flush(); }
      flush();
    }
  };
  edgeLines(and(and(carr, solid), rect), 0);
  edgeLines(and(solid, rect).length && water.length ? sub(rect, water) : [], 1);
  // Lignes jaunes le long des bordures des rues.
  if (road.length) { const y = and(sub(grow(road, -0.35), []), rect); edgeLines(y, 2); if (c.urban) edgeLines(and(grow(road, -0.6), rect), 2); }

  // Filtrage du mobilier et des arbres
  const hit = (polys, x, y) => { let inq = 0; const px = x * S, py = y * S; for (const r of polys) { let q = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > py) !== (r[j].y > py) && px < ((r[j].x - r[i].x) * (py - r[i].y)) / (r[j].y - r[i].y) + r[i].x) q = !q; if (q) inq++; } return inq % 2 === 1; };
  const bl = c.bldPolys.map(([k, p]) => ({ p: T(p), bb: bboxOf(T(p)), k }));
  const inBld = (x, y, m = 0) => bl.some((b) => x > b.bb[0] - m && x < b.bb[2] + m && y > b.bb[1] - m && y < b.bb[3] + m && (inRing(x, y, b.p) || (m && [[m, 0], [-m, 0], [0, m], [0, -m]].some(([a, d]) => inRing(x + a, y + d, b.p)))));
  const landHit = (x, y) => hit(solid, x, y);
  const props = [];
  for (const [k, x, y, a, v] of c.props) { const [lx, ly2] = L(x, y); if ((k <= 1 || k === PROP.lampHigh) && !v ? hit(carr, lx, ly2) || inBld(lx, ly2) : inBld(lx, ly2)) { if (k !== PROP.signal) continue; } props.push(k, Math.round(lx * S), Math.round(ly2 * S), Math.round(a * 1000), Math.round(k === PROP.lamp || k === PROP.lampHigh ? v * 100 : v)); }
  const trees = [];
  const tGrid = new Set(); const tKey = (x, y) => `${Math.round(x / 5)},${Math.round(y / 5)}`;
  for (const [x, y, h, k] of c.trees) { const [lx, ly2] = L(x, y); if (hit(carr, lx, ly2) || inBld(lx, ly2, 0.8) || !landHit(lx, ly2)) continue; trees.push([lx, ly2, h, k]); tGrid.add(tKey(lx, ly2)); }
  const scatter = (polys, step, prob, kinds, hMin, hMax) => {
    if (!polys?.length) return;
    for (let i = 0; i * step < CELL; i++) for (let j = 0; j * step < CELL; j++) {
      const s = hash(i * 733 + j * 19 + c.cx * 9176 + c.cy * 523); if (s > prob) continue;
      const x = -H + (i + hash(i + j * 97 + c.cx)) * step, y = -H + (j + hash(j + i * 89 + c.cy)) * step;
      if (Math.abs(x) > H || Math.abs(y) > H || tGrid.has(tKey(x, y)) || !hit(polys, x, y) || hit(carr, x, y) || inBld(x, y, 2)) continue;
      const q = hash(i * 31 + j * 7 + c.cx * 3); trees.push([x, y, Math.round(hMin + q * (hMax - hMin)), kinds[Math.floor(hash(i * 5 + j * 11) * kinds.length)]]); tGrid.add(tKey(x, y));
    }
  };
  const got = (k) => layers.filter((l) => l[0] === k).flatMap((l) => l[1]);
  scatter(got(G.forest), 7.5, 0.85, [0, 1, 2, 2, 1], 11, 22);
  scatter(got(G.park), 15, trees.length > 60 ? 0.12 : 0.5, [0, 1, 1, 2, 4, 3], 7, 15);
  scatter(got(G.grass), 14, trees.length > 60 ? 0.08 : 0.42, [1, 1, 3, 4, 2], 5, 12);
  const parked = []; for (const [x, y, a, s] of c.parked) { const [lx, ly2] = L(x, y); if (inBld(lx, ly2, 1) || !hit(road, lx, ly2)) continue; parked.push(Math.round(lx * S), Math.round(ly2 * S), Math.round(a * 1000), s); }
  // Parkings : rangées de places dans les surfaces de stationnement en plein air.
  if (areas[G.service]) for (const r of areas[G.service]) { if (Clipper.area(r) < 250 * S * S) continue; const pts = r.map((q) => [q.x / S, q.y / S]); let bi = 0, bd = 0; for (let i = 0; i < pts.length; i++) { const d = dist(pts[i], pts[(i + 1) % pts.length]); if (d > bd) { bd = d; bi = i; } } const a = pts[bi], b = pts[(bi + 1) % pts.length], ux = (b[0] - a[0]) / bd, uy = (b[1] - a[1]) / bd; for (let v = 3.2; v < 60; v += 8.4) for (let u = 2; u < bd - 2; u += 2.6) { const x = a[0] + ux * u - uy * v, y = a[1] + uy * u + ux * v; if (Math.abs(x) > H || Math.abs(y) > H || !inRing(x, y, pts) || hit(carr, x, y) || inBld(x, y, 2)) continue; const s = hash(Math.round(x * 10) * 31 + Math.round(y * 10)); if (s < 0.62) parked.push(Math.round(x * S), Math.round(y * S), Math.round(Math.atan2(ux, -uy) * 1000) + (s < 0.2 ? 3142 : 0), Math.floor(s * 1500)); } }

  const marks = [], markT = []; for (const m of c.marks) { markT.push(m[0]); for (let i = 1; i < 9; i += 2) { marks.push(Math.round((m[i] - ox) * S), Math.round((m[i + 1] - oy) * S)); } }
  const edges = c.edges.filter((e) => near(bboxOf(e.p), 0)).map((e) => ({ ...e, p: e.p.flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]), h: e.h?.map((h) => Math.round(h * 100)) }));
  const barriers = c.barriers.map(([k, h, p]) => [k, h, T(p).flatMap(([x, y]) => [Math.round(x * S), Math.round(y * S)])]);
  const poi = c.poi.map(([n, x, y, k, s, lv]) => { const [lx, ly2] = L(x, y); return [n, Math.round(lx * S), Math.round(ly2 * S), k, s, lv]; });
  const rail = c.rail?.map((r) => r.p.flatMap(([x, y]) => [Math.round((x - ox) * S), Math.round((y - oy) * S)]));
  const clamp = (a) => Int16Array.from(a, (v) => Math.max(-32768, Math.min(32767, v)));
  return encodePack({ cx: c.cx, cy: c.cy, urban: c.urban ? 1 : 0, nWater, blds: c.blds, edges, barriers, poi, rail }, {
    xy: clamp(xy), ly: Uint8Array.from(ly), idx: xy.length / 2 > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx),
    ln: clamp(lines), lk: Uint8Array.from(lineK), lc: Uint16Array.from(lineN), mk: clamp(marks), mt: Uint8Array.from(markT),
    pr: Int16Array.from(props), tr: Int16Array.from(trees.flatMap(([x, y, h, k]) => [Math.round(x * S), Math.round(y * S), h, k])), pk: Int16Array.from(parked),
  });
}

parentPort.on('message', async (c) => {
  if (!c) return parentPort.close();
  const key = `${c.cx}_${c.cy}`;
  try { const buf = build(c); await writeFile(path.join(workerData.out, `c_${key}.bin`), buf); parentPort.postMessage({ key, bytes: buf.length }); } catch (err) { parentPort.postMessage({ key, err: err.stack?.split('\n').slice(0, 3).join(' | '), bytes: 0 }); }
});
