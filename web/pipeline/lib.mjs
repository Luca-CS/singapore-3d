// Petits outils géométriques (mètres, x = est, y = nord).
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const areaOf = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };
export const centroid = (p) => {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const c = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += c; x += (p[j][0] + p[i][0]) * c; y += (p[j][1] + p[i][1]) * c; }
  if (Math.abs(a) < 1e-6) return p[0].slice();
  return [x / (3 * a), y / (3 * a)];
};
export const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
export const bboxOf = (p) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of p) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; };
export const segDist = (px, py, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l)) : 0;
  const qx = a[0] + t * dx, qy = a[1] + t * dy;
  return [Math.hypot(px - qx, py - qy), qx, qy, t];
};
export const segCross = (a, b, c, d) => {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

/** Grille de hachage spatial : add(bbox, objet) puis query(bbox) ou at(x, y). */
export class Grid {
  constructor(size) { this.s = size; this.m = new Map(); }
  key(i, j) { return (i + 5000) * 20000 + j + 5000; }
  add([a, b, c, d], o) { const s = this.s; for (let i = Math.floor(a / s); i <= Math.floor(c / s); i++) for (let j = Math.floor(b / s); j <= Math.floor(d / s); j++) { const k = this.key(i, j); let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(o); } }
  at(x, y) { return this.m.get(this.key(Math.floor(x / this.s), Math.floor(y / this.s))) ?? []; }
  query([a, b, c, d]) { const s = this.s, out = new Set(); for (let i = Math.floor(a / s); i <= Math.floor(c / s); i++) for (let j = Math.floor(b / s); j <= Math.floor(d / s); j++) for (const o of this.m.get(this.key(i, j)) ?? []) out.add(o); return out; }
}

/** Polyligne paramétrée par la longueur : at(s) → [x, y, dirX, dirY]. */
export class Line {
  constructor(p) { this.p = p; this.c = [0]; for (let i = 1; i < p.length; i++) this.c.push(this.c[i - 1] + dist(p[i - 1], p[i])); this.len = this.c.at(-1); }
  at(s) {
    const { p, c } = this; let i = 1; while (i < p.length - 1 && c[i] < s) i++;
    const l = c[i] - c[i - 1] || 1e-6, t = (s - c[i - 1]) / l, dx = (p[i][0] - p[i - 1][0]) / l, dy = (p[i][1] - p[i - 1][1]) / l;
    return [p[i - 1][0] + dx * l * t, p[i - 1][1] + dy * l * t, dx, dy];
  }
  /** point décalé à droite de d (négatif = gauche). */
  off(s, d) { const [x, y, dx, dy] = this.at(s); return [x + dy * d, y - dx * d, dx, dy]; }
}
