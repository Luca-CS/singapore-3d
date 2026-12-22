// Étape 1 : extrait OSM de toute l'île → jeux bruts en mètres (x = est, y = nord), un fichier par thème.
// Sortie : data/web/raw/*.json (non versionnés, régénérables).
import path from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readOsmExtract } from '../../data-pipeline/lib/osmextract.mjs';
import { toLocal, assembleRings } from '../../data-pipeline/lib/geo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = path.join(ROOT, 'data/raw');
const OUT = path.join(ROOT, 'data/web/raw');
await mkdir(OUT, { recursive: true });

const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street', 'pedestrian',
  'footway', 'cycleway', 'path', 'steps', 'track', 'corridor', 'busway']);
const GREEN_LU = new Set(['grass', 'forest', 'recreation_ground', 'village_green', 'cemetery', 'meadow', 'orchard', 'farmland', 'plant_nursery', 'greenfield', 'flowerbed', 'construction', 'brownfield', 'railway', 'military', 'residential', 'commercial', 'retail', 'industrial']);
const GREEN_LE = new Set(['park', 'garden', 'pitch', 'golf_course', 'playground', 'nature_reserve', 'swimming_pool', 'track', 'common', 'dog_park', 'fitness_station', 'marina']);
const NATURAL = new Set(['wood', 'scrub', 'grassland', 'beach', 'sand', 'heath', 'wetland', 'water', 'bare_rock', 'shrubbery', 'tree_row']);
const NODES_HW = new Set(['traffic_signals', 'crossing', 'bus_stop', 'street_lamp']);

const isBuilding = (t) => (t.building && t.building !== 'no') || (t['building:part'] && t['building:part'] !== 'no');
const isArea = (t) => GREEN_LU.has(t.landuse) || GREEN_LE.has(t.leisure) || NATURAL.has(t.natural) || t.amenity === 'parking'
  || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.place === 'square'
  || (t.area === 'yes' && ROADS.has(t.highway)) || t['area:highway'] || t.man_made === 'pier' || t.man_made === 'bridge';

const sets = await readOsmExtract(path.join(RAW, 'Singapore.osm.gz'), {
  nodes: (t) => {
    const n = [];
    if (NODES_HW.has(t.highway)) n.push('nodes');
    if (t.name && (t.shop || t.amenity || t.tourism || t.office || t.historic || t.railway === 'subway_entrance' || t.railway === 'station')) n.push('poi');
    else if (['fire_hydrant'].includes(t.emergency) || ['bench', 'waste_basket', 'post_box', 'bicycle_parking'].includes(t.amenity)) n.push('props');
    return n;
  },
  ways: (t, refs) => {
    const n = [];
    if (ROADS.has(t.highway) && t.area !== 'yes') n.push('roads');
    if (isBuilding(t)) n.push('buildings');
    if (isArea(t)) n.push('areas');
    if (t.natural === 'coastline') n.push('coast');
    if (['subway', 'light_rail', 'monorail', 'rail'].includes(t.railway)) n.push('rail');
    if (['fence', 'wall', 'hedge', 'city_wall', 'retaining_wall'].includes(t.barrier) || t.natural === 'tree_row') n.push('barriers');
    void refs;
    return n;
  },
  relations: (t) => {
    const n = [];
    if (t.type !== 'multipolygon' && t.type !== 'building') return n;
    if (isBuilding(t)) n.push('buildings');
    if (isArea(t)) n.push('areas');
    return n;
  },
});

const r2 = (v) => Math.round(v * 100) / 100;
const loc = (g) => { const [x, y] = toLocal([g.lon, g.lat]); return [r2(x), r2(y)]; };
const line = (geom) => geom.map(loc);
const isClosed = (p) => p.length > 3 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1];
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if ((b > y) !== (e > y) && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; };

/** way fermé ou multipolygone → [[extérieur, trou, …], …] */
function polygons(el) {
  if (el.type === 'way') { const p = line(el.geometry); return isClosed(p) ? [[p.slice(0, -1)]] : []; }
  const get = (role) => assembleRings(el.members.filter((m) => m.type === 'way' && m.geometry && (role === 'outer' ? m.role !== 'inner' && m.role !== 'part' : m.role === 'inner')).map((m) => line(m.geometry)));
  const outs = get('outer').map((r) => [r.slice(0, -1)]).filter((r) => r[0].length > 2);
  for (const h of get('inner')) { const o = outs.find((q) => inRing(h[0], q[0])); if (o) o.push(h.slice(0, -1)); }
  return outs;
}

const save = async (name, data) => { await writeFile(path.join(OUT, `${name}.json`), JSON.stringify(data)); console.log(`  ${name} : ${data.length}`); };
const els = (n) => sets.get(n)?.elements ?? [];
const pick = (t, keys) => { const o = {}; for (const k of keys) if (t[k] !== undefined) o[k] = t[k]; return o; };

await save('roads', els('roads').filter((e) => e.geometry.length > 1).map((e) => ({ id: e.id, t: pick(e.tags, ['highway', 'name', 'lanes', 'oneway', 'width', 'bridge', 'tunnel', 'layer', 'junction', 'sidewalk', 'surface', 'covered', 'indoor', 'service', 'footway', 'busway:left', 'lanes:psv', 'maxspeed', 'turn:lanes', 'level']), p: line(e.geometry) })));
const bt = ['name', 'building', 'building:part', 'height', 'min_height', 'building:levels', 'building:min_level', 'roof:shape', 'roof:height', 'roof:levels', 'roof:colour', 'roof:material', 'building:colour', 'building:material', 'amenity', 'shop', 'tourism', 'office', 'religion', 'start_date', 'historic', 'residential', 'operator', 'addr:housenumber', 'addr:street', 'heritage', 'layer', 'location', 'parking'];
await save('buildings', els('buildings').flatMap((e) => polygons(e).map((p) => ({ id: e.id, t: pick(e.tags, bt), p }))));
await save('areas', els('areas').flatMap((e) => polygons(e).map((p) => ({ id: e.id, t: pick(e.tags, ['name', 'landuse', 'leisure', 'natural', 'amenity', 'waterway', 'place', 'highway', 'area:highway', 'man_made', 'surface', 'sport', 'layer', 'water']), p }))));
await save('coast', els('coast').map((e) => line(e.geometry)));
await save('rail', els('rail').map((e) => ({ t: pick(e.tags, ['railway', 'bridge', 'tunnel', 'layer', 'name', 'ref']), p: line(e.geometry) })));
await save('barriers', els('barriers').map((e) => ({ t: pick(e.tags, ['barrier', 'natural', 'height']), p: line(e.geometry) })));
await save('nodes', els('nodes').map((e) => ({ k: e.tags.highway, n: e.tags.name, s: e.tags.crossing || e.tags['crossing:markings'], p: loc(e) })));
await save('props', els('props').map((e) => ({ k: e.tags.emergency || e.tags.amenity, p: loc(e) })));
await save('poi', els('poi').map((e) => ({ n: e.tags.name, k: e.tags.shop || e.tags.amenity || e.tags.tourism || e.tags.historic || e.tags.railway || 'office', s: e.tags.shop ? 1 : 0, c: e.tags.cuisine, lv: e.tags.level, p: loc(e) })));

// Arbres : Trees.sg avec l'espèce (usage personnel, jamais redistribué), sinon rien.
const sp = JSON.parse(await readFile(path.join(RAW, 'treessg-species.json'), 'utf8'));
const info = JSON.parse(await readFile(path.join(RAW, 'treessg-species-info.json'), 'utf8'));
const PALM = /arecaceae|palmae/i;
const kindOf = (id) => {
  const n = sp[id]?.name ?? ''; const f = info[id]?.Family ?? '';
  if (/Samanea|Albizia|Falcataria|Enterolobium|Delonix|Parkia/i.test(n)) return 0;            // parasol
  if (/Cocos/i.test(n)) return 5;
  if (PALM.test(f) || /Roystonea|Ptychosperma|Archontophoenix|Livistona|Wodyetia|Cyrtostachys/i.test(n)) return 4;
  if (/Pterocarpus|Peltophorum|Lagerstroemia|Tabebuia|Handroanthus|Cassia|Xanthostemon/i.test(n)) return 1; // rond
  if (/Swietenia|Khaya|Hopea|Shorea|Cyrtophyllum|Fagraea|Dipterocarp|Eucalyptus|Casuarina|Polyalthia/i.test(n)) return 2; // élancé
  if (/Plumeria|Cratoxylum|Syzygium|Lagerstr|Bauhinia|Murraya/i.test(n)) return 3;             // petit
  return -1;
};
const csv = (await readFile(path.join(RAW, 'treessg-trees.csv'), 'utf8')).split('\n');
const trees = [];
for (let i = 1; i < csv.length; i++) {
  const c = csv[i].split(','); if (c.length < 10) continue;
  const lng = +c[8], lat = +c[9]; if (!(lng > 103) || !(lat > 1)) continue;
  const h = +c[6] || 6; let k = kindOf(c[2]); if (k < 0) k = h < 6 ? 3 : h > 15 ? 2 : 1;
  const [x, y] = toLocal([lng, lat]); trees.push([r2(x), r2(y), h, k]);
}
await save('trees', trees);
