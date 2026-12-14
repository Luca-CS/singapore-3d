// Outils géométriques : repère local en mètres, cellules de 250 m, anneaux de polygones, corridors.

// Origine commune avec la géoréférence UE (Scripts/setup_level.py).
export const ORIGIN = { lon: 103.8510, lat: 1.2840 };
export const CELL_M = 250;

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

/** [lon, lat] → [est, nord] en mètres autour de l'origine (projection locale, erreur < 0,1 % sur l'île). */
export function toLocal([lon, lat]) {
  return [(lon - ORIGIN.lon) * M_PER_DEG_LON, (lat - ORIGIN.lat) * M_PER_DEG_LAT];
}

export function toLonLat([x, y]) {
  return [ORIGIN.lon + x / M_PER_DEG_LON, ORIGIN.lat + y / M_PER_DEG_LAT];
}

export function cellOf([lon, lat]) {
  const [x, y] = toLocal([lon, lat]);
  return [Math.floor(x / CELL_M), Math.floor(y / CELL_M)];
}

export const cellKey = (cx, cy) => `${cx}_${cy}`;

/** Cellules touchées par une polyligne (boîte englobante de chaque segment, largeur de marge en m). */
export function cellsOfLine(points, marginM = 0) {
  const keys = new Set();
  for (let i = 0; i < points.length; i++) {
    const a = toLocal(points[i]);
    const b = toLocal(points[Math.min(i + 1, points.length - 1)]);
    const x0 = Math.floor((Math.min(a[0], b[0]) - marginM) / CELL_M);
    const x1 = Math.floor((Math.max(a[0], b[0]) + marginM) / CELL_M);
    const y0 = Math.floor((Math.min(a[1], b[1]) - marginM) / CELL_M);
    const y1 = Math.floor((Math.max(a[1], b[1]) + marginM) / CELL_M);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) keys.add(cellKey(cx, cy));
  }
  return keys;
}

export const round6 = (v) => Math.round(v * 1e6) / 1e6;
export const roundPt = ([lon, lat]) => [round6(lon), round6(lat)];

/** Géométrie Overpass (« out geom ») → [[lon, lat], …]. */
export const geomToPoints = (geometry) => geometry.map((g) => roundPt([g.lon, g.lat]));

/**
 * Assemble des chemins (relations multipolygones, littoral) en anneaux fermés
 * en raccordant leurs extrémités. Les morceaux qui ne se ferment pas sont ignorés.
 */
export function assembleRings(paths) {
  const key = (p) => `${p[0]},${p[1]}`;
  const pending = paths.filter((p) => p.length >= 2).map((p) => p.slice());
  const rings = [];
  while (pending.length) {
    let ring = pending.pop();
    let progress = true;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && progress) {
      progress = false;
      const end = key(ring[ring.length - 1]);
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        if (key(p[0]) === end) { ring = ring.concat(p.slice(1)); }
        else if (key(p[p.length - 1]) === end) { ring = ring.concat(p.slice(0, -1).reverse()); }
        else continue;
        pending.splice(i, 1);
        progress = true;
        break;
      }
    }
    if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

export function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = toLocal(ring[i]);
    const [x2, y2] = toLocal(ring[i + 1]);
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

/** Douglas-Peucker en mètres. */
export function simplify(points, toleranceM) {
  if (points.length <= 3) return points;
  const local = points.map(toLocal);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const [ax, ay] = local[i0];
    const [bx, by] = local[i1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    let best = -1, bestD = toleranceM;
    for (let i = i0 + 1; i < i1; i++) {
      const [px, py] = local[i];
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > bestD) { best = i; bestD = d; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i0, best], [best, i1]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Corridor d'une polyligne : un quadrilatère par segment (en lon/lat), largeur totale en m. */
export function corridorQuads(points, widthM) {
  const half = widthM / 2;
  const quads = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = toLocal(points[i]);
    const [bx, by] = toLocal(points[i + 1]);
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.5) continue;
    // Prolongé d'une demi-largeur aux deux bouts pour couvrir les jonctions.
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    const nx = -uy * half, ny = ux * half;
    const ex = ux * half, ey = uy * half;
    quads.push([[
      toLonLat([ax - ex + nx, ay - ey + ny]), toLonLat([bx + ex + nx, by + ey + ny]),
      toLonLat([bx + ex - nx, by + ey - ny]), toLonLat([ax - ex - nx, ay - ey - ny]),
      toLonLat([ax - ex + nx, ay - ey + ny]),
    ].map(roundPt)]);
  }
  return quads;
}

/** Cercle (polygone régulier) en lon/lat. */
export function circle([lon, lat], radiusM, sides = 10) {
  const [cx, cy] = toLocal([lon, lat]);
  const ring = [];
  for (let i = 0; i <= sides; i++) {
    const a = (2 * Math.PI * (i % sides)) / sides;
    ring.push(roundPt(toLonLat([cx + radiusM * Math.cos(a), cy + radiusM * Math.sin(a)])));
  }
  return [ring];
}

/** Rectangle d'une cellule, en lon/lat. */
export function cellBounds(key) {
  const [cx, cy] = key.split('_').map(Number);
  const [w, s] = toLonLat([cx * CELL_M, cy * CELL_M]);
  const [e, n] = toLonLat([(cx + 1) * CELL_M, (cy + 1) * CELL_M]);
  return { w, s, e, n };
}

/**
 * Polygone avec trous → un seul anneau : chaque trou est raccordé à l'extérieur par une fente
 * de largeur nulle. Les polygones de clipping Cesium (ACesiumCartographicPolygon) n'ont pas de trous.
 */
export function keyhole(polygon) {
  const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r.slice());
  let ring = open(polygon[0]);
  for (const holeRaw of polygon.slice(1)) {
    const hole = open(holeRaw);
    if (hole.length < 3) continue;
    let bi = 0, bj = 0, best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = toLocal(ring[i]);
      for (let j = 0; j < hole.length; j++) {
        const b = toLocal(hole[j]);
        const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
        if (d < best) { best = d; bi = i; bj = j; }
      }
    }
    const holeLoop = hole.slice(bj).concat(hole.slice(0, bj + 1));
    ring = ring.slice(0, bi + 1).concat(holeLoop, ring.slice(bi));
  }
  return ring.concat([ring[0]]);
}
