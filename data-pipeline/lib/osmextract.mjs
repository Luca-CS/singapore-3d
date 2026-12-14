// Lecture en flux d'un extrait OSM XML (gzip) et sélection des éléments utiles,
// au même format que les réponses Overpass (« out geom ») pour que build.mjs n'ait qu'un seul cas.
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const attr = (line, name) => {
  const m = line.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : undefined;
};
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * @param file   chemin du .osm.gz
 * @param select { nodes: (tags) => [noms], ways: (tags, refs) => [noms], relations: (tags) => [noms] }
 *               chaque fonction renvoie la liste des jeux (fichiers bruts) auxquels l'élément appartient.
 * @returns Map nom → { elements: [...] }
 */
export async function readOsmExtract(file, select) {
  const out = new Map();
  const push = (names, el) => {
    for (const n of names) {
      if (!out.has(n)) out.set(n, { elements: [] });
      out.get(n).elements.push(el);
    }
  };

  // Coordonnées de tous les nœuds (les chemins et relations en ont besoin).
  const nodeIndex = new Map();
  let lat = new Float64Array(1 << 20), lon = new Float64Array(1 << 20), nodeCount = 0;
  // Références de tous les chemins (les relations peuvent en avoir besoin).
  const wayRefs = new Map();

  let current = null; // élément en cours de lecture
  const rl = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });

  const finish = () => {
    if (!current) return;
    const { type, id, tags, refs, members } = current;
    if (type === 'node') {
      const names = select.nodes(tags);
      if (names.length) push(names, { type, id, lat: current.lat, lon: current.lon, tags });
    } else if (type === 'way') {
      const arr = Float64Array.from(refs);
      wayRefs.set(id, arr);
      const names = select.ways(tags, arr, nodeAt);
      if (names.length) push(names, { type, id, tags, geometry: geometryOf(arr) });
    } else if (type === 'relation') {
      const names = select.relations(tags);
      if (names.length) {
        const withGeom = names.some((n) => !n.endsWith('!refs'));
        const resolved = members.map((m) => {
          if (!withGeom) return m;
          if (m.type === 'way' && wayRefs.has(m.ref)) return { ...m, geometry: geometryOf(wayRefs.get(m.ref)) };
          if (m.type === 'node' && nodeIndex.has(m.ref)) { const p = nodeAt(m.ref); return { ...m, lat: p.lat, lon: p.lon }; }
          return m;
        });
        push(names.map((n) => n.replace(/!refs$/, '')), { type, id, tags, members: resolved });
      }
    }
    current = null;
  };

  function nodeAt(ref) {
    const i = nodeIndex.get(ref);
    return i === undefined ? null : { lat: lat[i], lon: lon[i] };
  }
  function geometryOf(refs) {
    const g = [];
    for (const r of refs) { const p = nodeAt(r); if (p) g.push(p); }
    return g;
  }

  for await (const raw of rl) {
    const line = raw.trim();
    if (line.startsWith('<node ')) {
      finish();
      const id = Number(attr(line, 'id'));
      const la = Number(attr(line, 'lat')), lo = Number(attr(line, 'lon'));
      if (nodeCount === lat.length) {
        const nl = new Float64Array(lat.length * 2); nl.set(lat); lat = nl;
        const no = new Float64Array(lon.length * 2); no.set(lon); lon = no;
      }
      lat[nodeCount] = la; lon[nodeCount] = lo; nodeIndex.set(id, nodeCount++);
      current = { type: 'node', id, lat: la, lon: lo, tags: {} };
      if (line.endsWith('/>')) finish();
    } else if (line.startsWith('<way ')) {
      finish();
      current = { type: 'way', id: Number(attr(line, 'id')), tags: {}, refs: [] };
    } else if (line.startsWith('<relation ')) {
      finish();
      current = { type: 'relation', id: Number(attr(line, 'id')), tags: {}, members: [] };
    } else if (current && line.startsWith('<tag ')) {
      current.tags[unescape(attr(line, 'k'))] = unescape(attr(line, 'v') ?? '');
    } else if (current && line.startsWith('<nd ')) {
      current.refs.push(Number(attr(line, 'ref')));
    } else if (current && line.startsWith('<member ')) {
      current.members.push({ type: attr(line, 'type'), ref: Number(attr(line, 'ref')), role: unescape(attr(line, 'role') ?? '') });
    } else if (line.startsWith('</node>') || line.startsWith('</way>') || line.startsWith('</relation>')) {
      finish();
    }
  }
  finish();
  console.log(`  extrait lu : ${nodeCount} nœuds, ${wayRefs.size} chemins`);
  return out;
}
