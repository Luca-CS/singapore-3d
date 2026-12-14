// Télécharge toutes les sources ouvertes dans data/raw/ (cache : relancer ne retélécharge rien).
// Option --force pour tout rafraîchir. Sources et licences : SPEC §5, et data/manifest.json après build.
//
// OSM vient de l'extrait quotidien de BBBike pour Singapour (plus fiable qu'Overpass, souvent saturé) ;
// il est découpé ici en jeux bruts au format Overpass (osm-<jeu>.json).
import path from 'node:path';
import { stat } from 'node:fs/promises';
import { RAW, dataGovSg, download, writeJson } from './lib/sources.mjs';
import { readOsmExtract } from './lib/osmextract.mjs';

const force = process.argv.includes('--force');
const opts = { force };

const ROAD_CLASSES = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
  'living_street', 'pedestrian', 'footway', 'cycleway', 'path', 'steps',
]);
const NODE_HIGHWAY = new Set(['traffic_signals', 'crossing', 'bus_stop', 'street_lamp']);
const RAIL = new Set(['subway', 'light_rail', 'monorail']);
const RAIL_ROUTES = new Set(['subway', 'light_rail', 'monorail', 'train']);
const CHINATOWN = { s: 1.2770, w: 103.8400, n: 1.2875, e: 103.8490 };
// Centre historique (bâtiments générés) : Tiong Bahru, Chinatown, Tanjong Pagar, quais, Kampong Glam, Little India.
const CENTRAL = { s: 1.2700, w: 103.8240, n: 1.3150, e: 103.8650 };
const inBox = (p, b) => p && p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e;
const isWater = (t) => t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir';

const exists = async (f) => { try { await stat(f); return true; } catch { return false; } };

console.log('OSM (extrait BBBike, ODbL) :');
const extract = await download('Singapore.osm.gz', 'https://download.bbbike.org/osm/bbbike/Singapore/Singapore.osm.gz', opts);
void extract;
if (force || !(await exists(path.join(RAW, 'osm-roads.json')))) {
  const sets = await readOsmExtract(path.join(RAW, 'Singapore.osm.gz'), {
    nodes: (t) => {
      const n = [];
      if (NODE_HIGHWAY.has(t.highway) || (t.public_transport === 'platform' && t.bus === 'yes')) n.push('nodes');
      if (t.natural === 'tree') n.push('trees');
      return n;
    },
    ways: (t, refs, nodeAt) => {
      const n = [];
      if (ROAD_CLASSES.has(t.highway)) n.push('roads');
      if (isWater(t)) n.push('water');
      if (t.natural === 'coastline') n.push('coastline');
      if (RAIL.has(t.railway)) n.push('rail-ways');
      if (t.building) {
        const p = nodeAt(refs[0]);
        if (p && p.lat >= CHINATOWN.s && p.lat <= CHINATOWN.n && p.lon >= CHINATOWN.w && p.lon <= CHINATOWN.e) n.push('buildings-chinatown');
      }
      return n;
    },
    relations: (t) => {
      const n = [];
      if (isWater(t)) n.push('water');
      if (t.route === 'bus') n.push('bus');
      if (RAIL_ROUTES.has(t.route)) n.push('rail-routes!refs');
      return n;
    },
  });
  for (const name of ['roads', 'nodes', 'water', 'coastline', 'trees', 'bus', 'rail-ways', 'rail-routes', 'buildings-chinatown']) {
    const data = sets.get(name) ?? { elements: [] };
    await writeJson(path.join(RAW, `osm-${name}.json`), data);
    console.log(`  osm-${name} : ${data.elements.length} éléments`);
  }
}
if (force || !(await exists(path.join(RAW, 'osm-buildings-central.json')))) {
  const sets = await readOsmExtract(path.join(RAW, 'Singapore.osm.gz'), {
    nodes: () => [],
    ways: (t, refs, nodeAt) => (t.building && inBox(nodeAt(refs[0]), CENTRAL) ? ['buildings-central'] : []),
    relations: () => [],
  });
  const data = sets.get('buildings-central') ?? { elements: [] };
  await writeJson(path.join(RAW, 'osm-buildings-central.json'), data);
  console.log(`  osm-buildings-central : ${data.elements.length} éléments`);
}

console.log('URA Master Plan 2019 (data.gov.sg, Singapore Open Data Licence) :');
await dataGovSg('ura-subzones-2019', 'd_8594ae9ff96d0c708bc2af633048edfb', opts);
await dataGovSg('ura-planning-areas-2019', 'd_4765db0e87b9c86336792efe8a1f7a66', opts);

console.log('Arbres Trees.sg (© NParks, via github.com/cheeaun/sgtreesdata) :');
const base = 'https://raw.githubusercontent.com/cheeaun/sgtreesdata/master/data/';
await download('treessg-trees.csv', base + 'trees.csv', opts);
await download('treessg-species.json', base + 'species.json', opts);
await download('treessg-species-info.json', base + 'species-info.json', opts);
await download('treessg-heritage.json', base + 'heritage-trees.json', opts);

console.log('Sources prêtes dans data/raw/.');
