// Téléchargement des sources ouvertes (SPEC §5), mises en cache dans data/raw/.
// Rien ne provient des tuiles Google (SPEC §2).
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA = path.join(ROOT, 'data');
export const RAW = path.join(DATA, 'raw');

// Île entière, îles du sud et Changi compris : sud, ouest, nord, est.
export const BBOX = [1.15, 103.59, 1.48, 104.10];

const USER_AGENT = 'singapore-3d-data-pipeline (open data, personal project)';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exists(file) {
  try { await stat(file); return true; } catch { return false; }
}

export async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value));
}

/** Requête Overpass avec cache local et repli sur plusieurs serveurs. */
export async function overpass(name, body, { force = false } = {}) {
  const cache = path.join(RAW, `osm-${name}.json`);
  if (!force && await exists(cache)) return readJson(cache);

  const [s, w, n, e] = BBOX;
  const query = `[out:json][timeout:600][maxsize:1073741824][bbox:${s},${w},${n},${e}];\n${body}`;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of OVERPASS) {
      try {
        process.stdout.write(`  overpass ${name} ← ${new URL(url).host} … `);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(15 * 60 * 1000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json.remark && /error|timed out|runtime/i.test(json.remark)) throw new Error(json.remark);
        console.log(`${json.elements.length} éléments`);
        await writeJson(cache, json);
        return json;
      } catch (err) {
        console.log(`échec (${err.message})`);
        lastError = err;
      }
    }
    await sleep(30000 * (attempt + 1));
  }
  throw new Error(`Overpass ${name} : ${lastError?.message}`);
}

/** Jeu data.gov.sg (API v1 « poll-download »), mis en cache. */
export async function dataGovSg(name, datasetId, { force = false } = {}) {
  const cache = path.join(RAW, `${name}.geojson`);
  if (!force && await exists(cache)) return readJson(cache);

  for (let attempt = 0; attempt < 10; attempt++) {
    const poll = await fetch(`https://api-open.data.gov.sg/v1/public/api/datasets/${datasetId}/poll-download`,
      { headers: { 'User-Agent': USER_AGENT } });
    const body = await poll.json();
    const url = body?.data?.url;
    if (url) {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`${name} : HTTP ${res.status}`);
      const json = await res.json();
      await writeJson(cache, json);
      console.log(`  data.gov.sg ${name} : ${json.features?.length ?? 0} entités`);
      return json;
    }
    await sleep(3000);
  }
  throw new Error(`${name} : téléchargement data.gov.sg indisponible`);
}

/** Fichier téléchargé tel quel (releases GitHub, etc.), mis en cache. */
export async function download(name, url, { force = false } = {}) {
  const cache = path.join(RAW, name);
  if (!force && await exists(cache)) return readFile(cache);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${name} : HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(RAW, { recursive: true });
  await writeFile(cache, buf);
  console.log(`  ${name} : ${(buf.length / 1e6).toFixed(1)} Mo`);
  return buf;
}
