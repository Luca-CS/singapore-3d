// Constructeur de maillage compact : 32 octets par sommet, un seul format pour tout le monde statique.
export class Mesh {
  constructor(cap = 4096) { this.n = 0; this.cap = cap; this.pos = new Float32Array(cap * 3); this.nor = new Int8Array(cap * 4); this.uv = new Float32Array(cap * 2); this.col = new Uint8Array(cap * 4); this.mat = new Uint8Array(cap * 4); this.idx = new Uint32Array(cap * 2); this.ni = 0; }
  grow(v, i) {
    if (this.n + v > this.cap) { this.cap = Math.max(this.cap * 2, this.n + v); for (const [k, s] of [['pos', 3], ['nor', 4], ['uv', 2], ['col', 4], ['mat', 4]]) { const a = new this[k].constructor(this.cap * s); a.set(this[k]); this[k] = a; } }
    if (this.ni + i > this.idx.length) { const a = new Uint32Array(Math.max(this.idx.length * 2, this.ni + i)); a.set(this.idx); this.idx = a; }
  }
  v(x, y, z, nx, ny, nz, u, w, c, m, s = 0, r = 0, f = 0) {
    const n = this.n++; const a = n * 3, b = n * 4;
    this.pos[a] = x; this.pos[a + 1] = y; this.pos[a + 2] = z; this.nor[b] = nx * 127; this.nor[b + 1] = ny * 127; this.nor[b + 2] = nz * 127; this.uv[n * 2] = u; this.uv[n * 2 + 1] = w;
    this.col[b] = (c >> 16) & 255; this.col[b + 1] = (c >> 8) & 255; this.col[b + 2] = c & 255; this.col[b + 3] = 255; this.mat[b] = m; this.mat[b + 1] = s; this.mat[b + 2] = r; this.mat[b + 3] = f; return n;
  }
  /** marque les sommets ajoutés depuis q */
  tag(q, f) { for (let i = q; i < this.n; i++) this.mat[i * 4 + 3] = f; }
  tri(a, b, c) { this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c; }
  /** quad quelconque, sommets dans le sens trigonométrique vus de face. uv : [u0, v0, u1, v1] */
  quad(p, n, uv, c, m, s = 0, r = 0, f = 0) {
    this.grow(4, 6); const q = this.n;
    this.v(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], c, m, s, r, f); this.v(p[3], p[4], p[5], n[0], n[1], n[2], uv[2], uv[1], c, m, s, r, f);
    this.v(p[6], p[7], p[8], n[0], n[1], n[2], uv[2], uv[3], c, m, s, r, f); this.v(p[9], p[10], p[11], n[0], n[1], n[2], uv[0], uv[3], c, m, s, r, f);
    this.tri(q, q + 1, q + 2); this.tri(q, q + 2, q + 3);
  }
  /** Boîte orientée : centre (x, z), base y0, sommet y1, demi-largeurs a (selon l'angle) et b, sans dessous sauf si under. */
  box(x, z, y0, y1, a, b, ang, c, m, s = 0, r = 0, f = 0, under = false) {
    const ca = Math.cos(ang), sa = -Math.sin(ang); // axe local X = (cos, 0, -sin) dans le repère du jeu
    const P = (i, k, y) => [x + ca * i - sa * k, y, z + sa * i + ca * k];
    const sides = [[-a, b, a, b, [-sa, 0, ca], 2 * a], [a, b, a, -b, [ca, 0, sa], 2 * b], [a, -b, -a, -b, [sa, 0, -ca], 2 * a], [-a, -b, -a, b, [-ca, 0, -sa], 2 * b]];
    for (const [i0, k0, i1, k1, n, w] of sides) this.quad([...P(i0, k0, y0), ...P(i1, k1, y0), ...P(i1, k1, y1), ...P(i0, k0, y1)], n, [0, y0, w, y1], c, m, s, r, f);
    this.quad([...P(-a, b, y1), ...P(a, b, y1), ...P(a, -b, y1), ...P(-a, -b, y1)], [0, 1, 0], [0, 0, 2 * a, 2 * b], c, m, s, r, f);
    if (under) this.quad([...P(-a, -b, y0), ...P(a, -b, y0), ...P(a, b, y0), ...P(-a, b, y0)], [0, -1, 0], [0, 0, 2 * a, 2 * b], c, m, s, r, f);
  }
  /** Cylindre vertical (ou cône tronqué). */
  cyl(x, z, y0, y1, r0, r1, k, c, m, s = 0, r = 0, cap = false) {
    this.grow((k + 1) * 2 + (cap ? k + 1 : 0), k * 9); const q = this.n;
    for (let i = 0; i <= k; i++) { const t = (i / k) * Math.PI * 2, cx = Math.cos(t), cz = Math.sin(t); this.v(x + cx * r0, y0, z + cz * r0, cx, 0, cz, t * r0, y0, c, m, s, r); this.v(x + cx * r1, y1, z + cz * r1, cx, 0, cz, t * r0, y1, c, m, s, r); }
    for (let i = 0; i < k; i++) { const a = q + i * 2; this.tri(a, a + 1, a + 2); this.tri(a + 1, a + 3, a + 2); }
    if (cap) { const o = this.n; this.v(x, y1, z, 0, 1, 0, 0, 0, c, m, s, r); for (let i = 0; i < k; i++) { const t = (i / k) * Math.PI * 2; this.v(x + Math.cos(t) * r1, y1, z + Math.sin(t) * r1, 0, 1, 0, Math.cos(t) * r1, Math.sin(t) * r1, c, m, s, r); } for (let i = 0; i < k; i++) this.tri(o, o + 1 + ((i + 1) % k), o + 1 + i); }
  }
  /** Tube le long de points 3D. */
  tube(pts, rad, k, c, m, s = 0) {
    this.grow(pts.length * (k + 1), (pts.length - 1) * k * 6); const q = this.n; let px = 0, py = 0, pz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      if (!i) { if (Math.abs(ty) < 0.9) { px = -tz; py = 0; pz = tx; } else { px = 1; py = 0; pz = 0; } } const d = px * tx + py * ty + pz * tz; px -= d * tx; py -= d * ty; pz -= d * tz; const g = Math.hypot(px, py, pz) || 1; px /= g; py /= g; pz /= g;
      const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px; const R = Array.isArray(rad) ? rad[i] : rad;
      for (let j = 0; j <= k; j++) { const t = (j / k) * Math.PI * 2, u = Math.cos(t), w = Math.sin(t); const nx = px * u + qx * w, ny = py * u + qy * w, nz = pz * u + qz * w; this.v(pts[i][0] + nx * R, pts[i][1] + ny * R, pts[i][2] + nz * R, nx, ny, nz, t * R, i, c, m, s); }
    }
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < k; j++) { const a = q + i * (k + 1) + j; this.tri(a, a + 1, a + k + 1); this.tri(a + 1, a + k + 2, a + k + 1); }
  }
  finish() {
    if (!this.ni) return null; const n = this.n; let y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const x = this.pos[i * 3], y = this.pos[i * 3 + 1], z = this.pos[i * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    return { pos: this.pos.slice(0, n * 3), nor: this.nor.slice(0, n * 4), uv: this.uv.slice(0, n * 2), col: this.col.slice(0, n * 4), mat: this.mat.slice(0, n * 4), idx: n > 65535 ? this.idx.slice(0, this.ni) : Uint16Array.from(this.idx.subarray(0, this.ni)), box: [x0, y0, z0, x1, y1, z1] };
  }
}
export const buffersOf = (g) => (g ? [g.pos.buffer, g.nor.buffer, g.uv.buffer, g.col.buffer, g.mat.buffer, g.idx.buffer] : []);

/** Repère de mur : pt(u le long, v hauteur, d vers l'extérieur). */
export class Wall {
  constructor(ax, az, bx, bz) { const l = Math.hypot(bx - ax, bz - az) || 1e-6; this.ax = ax; this.az = az; this.len = l; this.ux = (bx - ax) / l; this.uz = (bz - az) / l; this.nx = -this.uz; this.nz = this.ux; this.n = [this.nx, 0, this.nz]; this.u = [this.ux, 0, this.uz]; this.mu = [-this.ux, 0, -this.uz]; this.mn = [-this.nx, 0, -this.nz]; }
  pt(u, v, d) { return [this.ax + this.ux * u + this.nx * d, v, this.az + this.uz * u + this.nz * d]; }
  /** panneau parallèle au mur */
  face(m, u0, u1, v0, v1, d, c, mt, s = 0, r = 0, f = 0, uv) { if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return; m.quad([...this.pt(u0, v0, d), ...this.pt(u1, v0, d), ...this.pt(u1, v1, d), ...this.pt(u0, v1, d)], this.n, uv ?? [u0, v0, u1, v1], c, mt, s, r, f); }
  /** boîte en saillie de d0 à d1 (avant, dessus, dessous, côtés) */
  block(m, u0, u1, v0, v1, d0, d1, c, mt, s = 0, r = 0, f = 0) {
    this.face(m, u0, u1, v0, v1, d1, c, mt, s, r, f);
    m.quad([...this.pt(u0, v1, d1), ...this.pt(u1, v1, d1), ...this.pt(u1, v1, d0), ...this.pt(u0, v1, d0)], [0, 1, 0], [u0, 0, u1, d1 - d0], c, mt, s, r, f);
    m.quad([...this.pt(u0, v0, d0), ...this.pt(u1, v0, d0), ...this.pt(u1, v0, d1), ...this.pt(u0, v0, d1)], [0, -1, 0], [u0, 0, u1, d1 - d0], c, mt, s, r, f);
    m.quad([...this.pt(u0, v0, d0), ...this.pt(u0, v0, d1), ...this.pt(u0, v1, d1), ...this.pt(u0, v1, d0)], this.mu, [0, v0, d1 - d0, v1], c, mt, s, r, f);
    m.quad([...this.pt(u1, v0, d1), ...this.pt(u1, v0, d0), ...this.pt(u1, v1, d0), ...this.pt(u1, v1, d1)], this.u, [0, v0, d1 - d0, v1], c, mt, s, r, f);
  }
  /** tableaux d'une ouverture, de la profondeur d0 (fond) à d1 (nu du mur) */
  reveal(m, u0, u1, v0, v1, d0, d1, c, mt, s = 0, r = 0) {
    m.quad([...this.pt(u0, v0, d1), ...this.pt(u0, v0, d0), ...this.pt(u0, v1, d0), ...this.pt(u0, v1, d1)], this.u, [0, v0, d1 - d0, v1], c, mt, s, r);
    m.quad([...this.pt(u1, v0, d0), ...this.pt(u1, v0, d1), ...this.pt(u1, v1, d1), ...this.pt(u1, v1, d0)], this.mu, [0, v0, d1 - d0, v1], c, mt, s, r);
    m.quad([...this.pt(u0, v0, d1), ...this.pt(u1, v0, d1), ...this.pt(u1, v0, d0), ...this.pt(u0, v0, d0)], [0, 1, 0], [u0, 0, u1, d1 - d0], c, mt, s, r);
    m.quad([...this.pt(u0, v1, d0), ...this.pt(u1, v1, d0), ...this.pt(u1, v1, d1), ...this.pt(u0, v1, d1)], [0, -1, 0], [u0, 0, u1, d1 - d0], c, mt, s, r);
  }
  /** mur plein de u0..u1 × v0..v1 percé d'une ouverture */
  pierced(m, u0, u1, v0, v1, o, c, mt, s = 0, r = 0, d = 0) { this.face(m, u0, o[0], v0, v1, d, c, mt, s, r); this.face(m, o[1], u1, v0, v1, d, c, mt, s, r); this.face(m, o[0], o[1], v0, o[2], d, c, mt, s, r); this.face(m, o[0], o[1], o[3], v1, d, c, mt, s, r); }
}
