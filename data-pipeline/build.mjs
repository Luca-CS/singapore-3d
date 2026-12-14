// Construit data/ à partir de data/raw/ (SPEC §5). Lancer d'abord fetch.mjs.
// Sorties (lon/lat en degrés, hauteurs et largeurs en mètres) :
//   manifest.json        origine, taille des cellules, compteurs, sources et licences
//   roads.json           toutes les voies (id → géométrie et attributs)
//   cells/<cx>_<cy>.json par cellule de 250 m : ids des voies, arbres, nœuds, zones de clipping
//   water.json           plans d'eau (baie/réservoirs, rivière, bassins) ; clip/water.json
//   coastline.json       contour des îles (minimap)
//   areas.json           sous-zones et planning areas URA 2019
//   bus.json, mrt.json   lignes de bus, voies de MRT (portions aériennes marquées)
//   buildings-central.json    emprises du centre historique (devantures 4b, bâtiments générés)
import { readFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import polygonClipping from 'polygon-clipping';
import earcut from 'earcut';
import { DATA, RAW, readJson, writeJson } from './lib/sources.mjs';
import {
  ORIGIN, CELL_M, cellOf, cellKey, cellsOfLine, geomToPoints, roundPt, assembleRings, ringArea,
  simplify, corridorQuads, circle, cellBounds, keyhole, toLocal,
} from './lib/geo.mjs';

const t0 = Date.now();
const log = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${msg}`);
const osm = (name) => readJson(path.join(RAW, `osm-${name}.json`));

const cells = new Map();
const cell = (key) => {
  if (!cells.has(key)) cells.set(key, { roads: [], trees: [], nodes: [], clipRoads: [], clipBridges: [], clipTrees: [] });
  return cells.get(key);
};

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
const DEFAULT_LANES = {
  motorway: 3, trunk: 3, primary: 2, secondary: 2, tertiary: 2, unclassified: 2, residential: 2,
  service: 1, living_street: 1, motorway_link: 1, trunk_link: 1, primary_link: 1, secondary_link: 1,
  tertiary_link: 1, pedestrian: 0, footway: 0, cycleway: 0, path: 0, steps: 0,
};
const FOOT = new Set(['pedestrian', 'footway', 'cycleway', 'path', 'steps']);
const NO_SIDEWALK = new Set(['motorway', 'motorway_link', 'trunk_link', 'service']);
const LANE_M = 3.4;

function roadAttributes(t) {
  const h = t.highway;
  const onewayTag = t.oneway ?? (h === 'motorway' || h.endsWith('_link') || t.junction === 'roundabout' ? 'yes' : 'no');
  const oneway = onewayTag === 'yes' || onewayTag === '1' ? 1 : onewayTag === '-1' ? -1 : 0;
  let lanes = parseInt(t.lanes, 10);
  if (!Number.isFinite(lanes) || lanes <= 0) {
    lanes = DEFAULT_LANES[h] ?? 1;
    if (oneway === 0 && lanes === 1 && !FOOT.has(h)) lanes = 2;
  }
  const footWidth = h === 'steps' ? 2 : h === 'pedestrian' ? 6 : h === 'cycleway' ? 2.5 : 2;
  const roadWidth = FOOT.has(h) ? footWidth : (parseFloat(t.width) || lanes * LANE_M);
  const sidewalk = FOOT.has(h) || NO_SIDEWALK.has(h) || t.sidewalk === 'no' || t.sidewalk === 'none' ? 0
    : t.sidewalk === 'left' || t.sidewalk === 'right' ? 1 : 2;
  return {
    h, lanes, oneway, w: Math.round(roadWidth * 10) / 10, sw: sidewalk,
    br: t.bridge && t.bridge !== 'no' ? 1 : 0,
    tu: (t.tunnel && t.tunnel !== 'no') || t.covered === 'yes' ? 1 : 0,
    ly: parseInt(t.layer, 10) || 0,
    n: t.name || t.ref || undefined,
  };
}

log('routes…');
const roads = {};
for (const el of (await osm('roads')).elements) {
  if (el.type !== 'way' || !el.geometry) continue;
  const pts = geomToPoints(el.geometry);
  const a = roadAttributes(el.tags);
  roads[el.id] = { ...a, p: pts };
  const totalWidth = a.w + a.sw * 2.0;
  for (const key of cellsOfLine(pts, totalWidth / 2)) cell(key).roads.push(el.id);
  // Corridor découpé dans les tuiles : la chaussée seule (pas les trottoirs : ils passent souvent
  // sous les galeries couvertes des shophouses, et la découpe entaillait les façades). Ni les
  // voies de service, souvent sous des auvents. Les ponts et viaducs ne sont pas découpés, et leur
  // emprise est retirée des corridors au sol (sinon la route dessous trouerait le viaduc).
  if (!a.tu && !FOOT.has(a.h) && a.h !== 'service') {
    const elevated = a.br || a.ly > 0;
    for (const q of corridorQuads(pts, elevated ? totalWidth : Math.max(a.w - 0.4, 2.5))) {
      for (const key of cellsOfLine(q[0], 0)) (elevated ? cell(key).clipBridges : cell(key).clipRoads).push(q);
    }
  }
}
log(`  ${Object.keys(roads).length} voies`);

// ---------------------------------------------------------------------------
// Nœuds : feux, passages piétons, arrêts de bus, lampadaires
// ---------------------------------------------------------------------------
log('nœuds…');
const NODE_KIND = { traffic_signals: 's', crossing: 'x', bus_stop: 'b', street_lamp: 'l' };
let nodeCount = 0;
const busStopsById = {};
for (const el of (await osm('nodes')).elements) {
  if (el.type !== 'node') continue;
  const kind = NODE_KIND[el.tags?.highway] ?? (el.tags?.bus === 'yes' ? 'b' : null);
  if (!kind) continue;
  const p = roundPt([el.lon, el.lat]);
  const entry = [p[0], p[1], kind];
  if (kind === 'b') {
    entry.push(el.tags.name || '', el.tags.ref || el.tags['asset_ref'] || '');
    busStopsById[el.id] = entry;
  }
  cell(cellKey(...cellOf(p))).nodes.push(entry);
  nodeCount++;
}
log(`  ${nodeCount} nœuds`);

// ---------------------------------------------------------------------------
// Arbres : Trees.sg (NParks) en priorité, sinon OSM natural=tree
// ---------------------------------------------------------------------------
// Catégories visuelles (SPEC §4b) : rain tree, angsana, palmier, tembusu, feuillu générique.
function treeKind(name = '', family = '') {
  if (/samanea saman|albizia saman/i.test(name)) return 'rain';
  if (/pterocarpus indicus/i.test(name)) return 'angsana';
  if (/fagraea fragrans|cyrtophyllum fragrans/i.test(name)) return 'tembusu';
  if (/arecaceae|palmae/i.test(family)) return 'palm';
  if (/araucaria|casuarina|pinus/i.test(name)) return 'conifer';
  return 'broad';
}
const CROWN = { rain: 0.9, angsana: 0.6, tembusu: 0.35, palm: 0.3, conifer: 0.25, broad: 0.45 }; // rayon / hauteur

log('arbres…');
let treeSource = 'OSM';
let treeCount = 0;
try {
  const species = await readJson(path.join(RAW, 'treessg-species.json'));
  const info = await readJson(path.join(RAW, 'treessg-species-info.json'));
  const csv = await readFile(path.join(RAW, 'treessg-trees.csv'), 'utf8');
  const lines = csv.split(/\r?\n/);
  const head = lines[0].split(',');
  const col = (n) => head.indexOf(n);
  const [iSp, iH, iLng, iLat] = [col('species_id'), col('height_est'), col('lng'), col('lat')];
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(',');
    if (f.length < head.length) continue;
    const lon = parseFloat(f[iLng]), lat = parseFloat(f[iLat]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const sp = f[iSp];
    const kind = treeKind(species[sp]?.name, info[sp]?.Family);
    const h = Math.max(3, parseFloat(f[iH]) || 8);
    const r = Math.round(Math.max(1.5, h * CROWN[kind]) * 10) / 10;
    const p = roundPt([lon, lat]);
    cell(cellKey(...cellOf(p))).trees.push([p[0], p[1], h, kind, r]);
    treeCount++;
  }
  treeSource = 'Trees.sg (NParks)';
} catch (err) {
  log(`  Trees.sg indisponible (${err.message}) : repli OSM`);
}
if (treeCount === 0) {
  for (const el of (await osm('trees')).elements) {
    const p = roundPt([el.lon, el.lat]);
    const h = parseFloat(el.tags?.height) || 9;
    const kind = treeKind(el.tags?.species || el.tags?.genus || '', el.tags?.leaf_type === 'palm' ? 'Arecaceae' : '');
    cell(cellKey(...cellOf(p))).trees.push([p[0], p[1], h, kind, Math.round(h * CROWN[kind] * 10) / 10]);
    treeCount++;
  }
}
for (const c of cells.values()) {
  for (const [lon, lat, , , r] of c.trees) c.clipTrees.push(circle([lon, lat], r * 0.85, 8));
}
log(`  ${treeCount} arbres (${treeSource})`);

// ---------------------------------------------------------------------------
// Eau et littoral
// ---------------------------------------------------------------------------
log('eau…');
function polygonsOf(el) {
  if (el.type === 'way' && el.geometry) {
    const ring = geomToPoints(el.geometry);
    return ring.length >= 4 && ring[0].join() === ring[ring.length - 1].join() ? [[ring]] : [];
  }
  if (el.type === 'relation' && el.members) {
    const outer = assembleRings(el.members.filter((m) => m.type === 'way' && m.geometry && m.role !== 'inner').map((m) => geomToPoints(m.geometry)));
    const inner = assembleRings(el.members.filter((m) => m.type === 'way' && m.geometry && m.role === 'inner').map((m) => geomToPoints(m.geometry)));
    return outer.map((o) => [o, ...inner]);
  }
  return [];
}
const water = [];
for (const el of (await osm('water')).elements) {
  const t = el.tags || {};
  const kind = t.water || (t.waterway === 'riverbank' ? 'river' : t.landuse === 'reservoir' ? 'reservoir' : 'water');
  for (const rings of polygonsOf(el)) {
    const simple = rings.map((r) => simplify(r, 1.0)).filter((r) => r.length >= 4);
    if (!simple.length || Math.abs(ringArea(simple[0])) < 50) continue;
    const flat = [], holes = [], verts = [];
    for (const r of simple) {
      const ring = r.slice(0, -1);
      if (verts.length) holes.push(verts.length);
      for (const p of ring) { verts.push(p); flat.push(...toLocal(p)); }
    }
    const tris = earcut(flat, holes.length ? holes : null);
    if (tris.length < 3) continue;
    water.push({ id: `${el.type[0]}${el.id}`, kind, n: t.name, v: verts, t: tris, clip: [keyhole(simple)] });
  }
}
log(`  ${water.length} plans d'eau`);

const coastRings = assembleRings((await osm('coastline')).elements.filter((e) => e.geometry).map((e) => geomToPoints(e.geometry)))
  .map((r) => simplify(r, 5));
// Garder les îles de Singapour (centre dans la bbox au sud du détroit de Johor, ~1,47° N).
const islands = coastRings.filter((r) => {
  const lat = r.reduce((s, p) => s + p[1], 0) / r.length;
  return lat < 1.465 && Math.abs(ringArea(r)) > 2000;
});
log(`  ${islands.length} îles`);

// ---------------------------------------------------------------------------
// Quartiers URA 2019
// ---------------------------------------------------------------------------
log('quartiers…');
function uraProps(f) {
  const p = f.properties || {};
  const desc = p.Description || p.description || '';
  const field = (k) => p[k] ?? (desc.match(new RegExp(`<th>${k}</th>\\s*<td>([^<]*)</td>`))?.[1]);
  return { subzone: field('SUBZONE_N'), area: field('PLN_AREA_N'), region: field('REGION_N') };
}
function featureRings(f) {
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map((poly) => poly.map((ring) => simplify(ring.map((c) => roundPt(c)), 3)));
}
const subzones = (await readJson(path.join(RAW, 'ura-subzones-2019.geojson'))).features.map((f) => {
  const p = uraProps(f);
  return { sz: titleCase(p.subzone), pa: titleCase(p.area), rg: titleCase(p.region), p: featureRings(f) };
});
const planningAreas = (await readJson(path.join(RAW, 'ura-planning-areas-2019.geojson'))).features.map((f) => {
  const p = uraProps(f);
  return { pa: titleCase(p.area), rg: titleCase(p.region), p: featureRings(f) };
});
function titleCase(s) {
  return (s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bMrt\b/g, 'MRT');
}
log(`  ${subzones.length} sous-zones, ${planningAreas.length} planning areas`);

// ---------------------------------------------------------------------------
// Bus et MRT
// ---------------------------------------------------------------------------
function chainWays(paths) {
  const out = [];
  for (const p of paths) {
    if (!out.length) { out.push(...p); continue; }
    const end = out[out.length - 1].join();
    if (p[0].join() === end) out.push(...p.slice(1));
    else if (p[p.length - 1].join() === end) out.push(...p.slice(0, -1).reverse());
    else if (out.length === paths[0].length && out[0].join() === p[0].join()) { out.reverse(); out.push(...p.slice(1)); }
    else if (out.length === paths[0].length && out[0].join() === p[p.length - 1].join()) { out.reverse(); out.push(...p.slice(0, -1).reverse()); }
    else out.push(...p); // trou dans la relation : on enchaîne quand même
  }
  return simplify(out, 1.0);
}

log('bus…');
const busRoutes = [];
for (const el of (await osm('bus')).elements) {
  if (el.type !== 'relation') continue;
  const t = el.tags || {};
  const ways = el.members.filter((m) => m.type === 'way' && m.geometry && !/platform|stop/.test(m.role)).map((m) => geomToPoints(m.geometry));
  if (!ways.length) continue;
  const stops = el.members.filter((m) => m.type === 'node' && /stop|platform/.test(m.role) && m.lat)
    .map((m) => [...roundPt([m.lon, m.lat]), busStopsById[m.ref]?.[3] || '']);
  busRoutes.push({ id: el.id, ref: t.ref, n: t.name, op: t.operator, c: t.colour, p: chainWays(ways), s: stops });
}
log(`  ${busRoutes.length} trajets de bus`);

log('MRT…');
const lineOfWay = {};
for (const el of (await osm('rail-routes')).elements) {
  if (el.type !== 'relation') continue;
  const t = el.tags || {};
  for (const m of el.members || []) {
    if (m.type === 'way' && !lineOfWay[m.ref]) lineOfWay[m.ref] = { ref: t.ref, n: t.name, c: t.colour, route: t.route };
  }
}
const railWays = [];
for (const el of (await osm('rail-ways')).elements) {
  if (el.type !== 'way' || !el.geometry) continue;
  const t = el.tags || {};
  const tunnel = t.tunnel && t.tunnel !== 'no' ? 1 : 0;
  const elevated = !tunnel && ((t.bridge && t.bridge !== 'no') || (parseInt(t.layer, 10) || 0) > 0) ? 1 : 0;
  const line = lineOfWay[el.id] || {};
  railWays.push({ id: el.id, k: t.railway, el: elevated, tu: tunnel, ref: line.ref, n: line.n || t.name, c: line.c || t.colour, p: geomToPoints(el.geometry) });
}
log(`  ${railWays.length} voies ferrées, ${railWays.filter((w) => w.el).length} aériennes`);

log('bâtiments du centre historique…');
const buildings = (await osm('buildings-central')).elements.filter((e) => e.geometry).map((e) => {
  const t = e.tags || {};
  return {
    id: e.id, lv: parseInt(t['building:levels'], 10) || undefined, h: parseFloat(t.height) || undefined,
    b: t.building, n: t.name, shop: t.shop || t.amenity || undefined, p: geomToPoints(e.geometry),
  };
});
log(`  ${buildings.length} emprises`);

// ---------------------------------------------------------------------------
// Clipping par cellule : union des corridors et des couronnes, coupée au bord de la cellule
// ---------------------------------------------------------------------------
function unionInCell(polys, key, minus = []) {
  if (!polys.length) return [];
  const { w, s, e, n } = cellBounds(key);
  const box = [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
  try {
    let merged = [];
    for (let i = 0; i < polys.length; i += 400) {
      merged = polygonClipping.union(merged, ...polys.slice(i, i + 400));
    }
    let result = polygonClipping.intersection(merged, box);
    if (minus.length) result = polygonClipping.difference(result, ...minus);
    return result
      .map((poly) => keyhole(poly.map((ring) => simplify(ring.map(roundPt), 0.3))))
      .filter((ring) => ring.length >= 4);
  } catch (err) {
    return [];
  }
}

log(`clipping de ${cells.size} cellules…`);
await rm(path.join(DATA, 'cells'), { recursive: true, force: true });
await mkdir(path.join(DATA, 'cells'), { recursive: true });
let done = 0, clipPolys = 0;
const cellIndex = [];
for (const [key, c] of cells) {
  const clipRoads = unionInCell(c.clipRoads, key, c.clipBridges);
  const clipTrees = unionInCell(c.clipTrees, key);
  clipPolys += clipRoads.length + clipTrees.length;
  await writeJson(path.join(DATA, 'cells', `${key}.json`), {
    roads: [...new Set(c.roads)], trees: c.trees, nodes: c.nodes, clip: { roads: clipRoads, trees: clipTrees },
  });
  cellIndex.push(key);
  if (++done % 1000 === 0) log(`  ${done}/${cells.size}`);
}

await writeJson(path.join(DATA, 'roads.json'), roads);
await writeJson(path.join(DATA, 'water.json'), water);
await writeJson(path.join(DATA, 'clip', 'water.json'), water.map((w) => w.clip));
await writeJson(path.join(DATA, 'coastline.json'), islands);
await writeJson(path.join(DATA, 'areas.json'), { subzones, planningAreas });
await writeJson(path.join(DATA, 'bus.json'), busRoutes);
await writeJson(path.join(DATA, 'mrt.json'), railWays);
await writeJson(path.join(DATA, 'buildings-central.json'), buildings);
await writeJson(path.join(DATA, 'manifest.json'), {
  generated: new Date().toISOString(),
  origin: ORIGIN, cellSizeM: CELL_M, cells: cellIndex,
  counts: {
    roads: Object.keys(roads).length, nodes: nodeCount, trees: treeCount, water: water.length, islands: islands.length,
    subzones: subzones.length, planningAreas: planningAreas.length, busRoutes: busRoutes.length,
    railWays: railWays.length, buildingsCentral: buildings.length, clipPolygons: clipPolys,
  },
  sources: [
    { data: 'routes, nœuds, eau, littoral, bus, MRT, bâtiments', source: 'OpenStreetMap via Overpass', licence: 'ODbL', credit: '© OpenStreetMap contributors' },
    { data: 'sous-zones et planning areas', source: 'URA Master Plan 2019, data.gov.sg', licence: 'Singapore Open Data Licence', credit: 'Contains information from URA Master Plan 2019 accessed from data.gov.sg' },
    { data: 'arbres', source: treeSource === 'OSM' ? 'OpenStreetMap' : 'Trees.sg via github.com/cheeaun/sgtreesdata (extrait 2021)', licence: treeSource === 'OSM' ? 'ODbL' : 'aucune licence ouverte explicite : usage personnel, données non redistribuées', credit: treeSource === 'OSM' ? '© OpenStreetMap contributors' : '© National Parks Board (Trees.sg)' },
  ],
  note: 'Aucune donnée dérivée des tuiles Google (SPEC §2).',
});
log(`terminé : ${cells.size} cellules, ${clipPolys} polygones de clipping`);
