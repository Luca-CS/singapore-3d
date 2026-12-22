// Monde : cellules chargées autour du joueur, détail au plus près, ville lointaine, collisions, rues.
import * as THREE from 'three/webgpu';
import { positionWorld, texture, uv, vec2 } from 'three/tsl';
import { CELL, TILE } from './shared.js';
import { U, lampTex, worldMaterial } from './engine.js';
import { Signs, waterMaterial } from './extras.js';
import { Uploader } from './upload.js';

const geo = (g) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 4, true)); b.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2)); b.setAttribute('tint', new THREE.BufferAttribute(g.col, 4, true)); b.setAttribute('mat', new THREE.BufferAttribute(g.mat, 4, true)); b.setIndex(new THREE.BufferAttribute(g.idx, 1)); const [x0, y0, z0, x1, y1, z1] = g.box; b.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)); b.boundingSphere = b.boundingBox.getBoundingSphere(new THREE.Sphere()); return b; };

export class World {
  constructor(E, layers, base) {
    this.E = E; this.up = new Uploader(E.renderer); this.base = base; this.cells = new Map(); this.index = new Set(); this.ready = []; this.busy = 0; this.listeners = []; this.pos = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1); this.stats = { applyMs: 0, tris: 0 };
    this.mask = new THREE.DataTexture(new Uint8Array(256 * 256), 256, 256, THREE.RedFormat); this.mask.needsUpdate = true;
    this.mat = worldMaterial(layers); this.farMat = worldMaterial(layers, { far: true, maskTex: this.mask }); this.water = waterMaterial(E); this.signs = new Signs(E); this.group = new THREE.Group(); E.scene.add(this.group); this.farTiles = new Map(); this.pending = new Map(); this.seq = 0;
    this.workers = Array.from({ length: Math.max(3, Math.min(6, (navigator.hardwareConcurrency || 8) - 4)) }, () => { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data }) => { const p = this.pending.get(data.id); this.pending.delete(data.id); this.busy--; if (data.err) { console.error(data.err); p.rej(new Error(data.err)); } else p.res(data.ok); }; return w; });
  }
  async init() {
    const j = await (await fetch(`${this.base}world/index.json`)).json(); this.names = j.names; for (const c of j.cells) this.index.add(c); for (const w of this.workers) w.postMessage({ type: 'init', names: j.names, base: new URL(this.base, location.href).href });
    this.tiles = await this.ask(0, { type: 'farCount' });
    const t = new THREE.Texture(await this.groundImg); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const g = await (await fetch(`${this.base}world/ground.json`)).json();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }); const q = positionWorld.xz.sub(vec2(g.x0, -g.y1)).div(vec2(g.x1 - g.x0, g.y1 - g.y0)); t.flipY = false; m.colorNode = texture(t, q).rgb; void uv; const p = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000).rotateX(-Math.PI / 2), m); p.position.y = -2.2; p.receiveShadow = false; this.E.scene.add(p); this.farGround = p;
  }
  ask(w, msg) { const id = ++this.seq; this.busy++; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.workers[w % this.workers.length].postMessage({ ...msg, id }); }); }
  wOf(cx, cy) { return Math.abs(cx * 7 + cy * 3); }
  mesh(g, mat, shadow = true, mir = false) { const m = new THREE.Mesh(g.isBufferGeometry ? g : geo(g), mat); if (mir) m.layers.enable(5); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; return m; }

  update(pos, dir) {
    this.pos.copy(pos); if (dir) this.dir.copy(dir); const t0 = performance.now(); const q = this.E.q;
/* envoi par tranches, puis mise en scène : jamais plus d'un lot par image en roulant */
    let left = this.boot ? 1e9 : this.ready.length > 12 ? 1572864 : this.ready.length > 5 ? 786432 : 393216; while (this.ready.length && left > 0 && performance.now() - t0 < (this.boot ? 40 : 3)) { const job = this.ready[0]; left -= this.up.step(job, left); if (!job.done) continue; this.ready.shift(); if (job.run() === false) this.up.drop(job); if (!this.boot) break; } this.stats.applyMs = performance.now() - t0;
    this.signs.tick(this.boot ? 99 : 1);
    if (this.busy > (this.boot ? 14 : 8)) return; const R = q.near, cx0 = Math.floor(pos.x / CELL), cy0 = Math.floor(-pos.z / CELL), n = Math.ceil(R / CELL); let best = null, bs = 1e9; const alt = Math.max(0, pos.y - 60);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const cx = cx0 + i, cy = cy0 + j, key = `${cx}_${cy}`; if (!this.index.has(key)) continue; const d = rectDist(pos.x, -pos.z, cx * CELL, cy * CELL, CELL); if (d > R) continue; const c = this.cells.get(key);
      const vx = (cx + 0.5) * CELL - pos.x, vz = -(cy + 0.5) * CELL - pos.z, l = Math.hypot(vx, vz) || 1, front = (vx * this.dir.x + vz * this.dir.z) / l; const s = d * (1.25 - 0.35 * front);
      if (!c) { if (s < bs) { bs = s; best = [0, cx, cy, key]; } } else if (c.loaded) for (let k = 0; k < 4; k++) { const dq = rectDist(pos.x, -pos.z, cx * CELL + (k & 1) * 128, cy * CELL + (k & 2 ? 0 : 128), 128) + alt; const D = c.detail[k]; if (dq < q.detail) { if (!D && c.lod1[k]) { const sc = dq * (1.25 - 0.35 * front) * 0.6; if (sc < bs) { bs = sc; best = [1, cx, cy, key, k]; } } } else if (D?.mesh !== undefined && dq > q.detail * 1.3) this.dropDetail(c, k); }
    }
    if (best) { if (best[0]) this.loadDetail(this.cells.get(best[3]), best[4]); else this.loadCell(best[1], best[2], best[3]); }
    if ((this.tick = (this.tick ?? 0) + 1) % 30 === 0) { for (const [k, c] of this.cells) if (c.loaded && rectDist(pos.x, -pos.z, c.cx * CELL, c.cy * CELL, CELL) > R * 1.25) this.unload(k, c); if (this.cells.size > 2 && !best) this.loadFar(); } else if (!best && this.tick % 4 === 0) this.loadFar();
  }
  /** de l'eau dans le champ, assez près pour qu'un reflet se voie ? */
  seesWater(cam) { if (cam.position.y > 420) return false; const f = this.fr ?? (this.fr = new THREE.Frustum()), m = this.fm ?? (this.fm = new THREE.Matrix4()), b = this.fb ?? (this.fb = new THREE.Box3()); f.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth); for (const c of this.cells.values()) if (c.water && c.loaded) { b.min.set(c.cx * CELL, -2, -(c.cy + 1) * CELL); b.max.set((c.cx + 1) * CELL, 0, -c.cy * CELL); if (f.intersectsBox(b)) return true; } return false; }
  /** un petit objet par matière, pour compiler les shaders d'avance */
  dummies(x, y, z) { const q = () => ({ pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), nor: new Int8Array(12), uv: new Float32Array(6), col: new Uint8Array(12), mat: new Uint8Array(12), idx: new Uint32Array([0, 1, 2]), box: [0, 0, 0, 1, 1, 1] }); const out = [[this.mat, true], [this.farMat, false], [this.signs.mat, false], [this.water, false]].map(([mat, sh]) => { const g = q(); const m = this.mesh(g, mat, sh, mat !== this.water && mat !== this.signs.mat); if (mat === this.water) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3)); b.setIndex(new THREE.BufferAttribute(g.idx, 1)); m.geometry = b; m.receiveShadow = false; } if (mat === this.farMat) m.receiveShadow = false; /* même variante que la vraie ville lointaine */ m.frustumCulled = false; m.position.set(x, y, z); m.updateMatrix(); this.group.add(m); m.updateMatrixWorld(true); return m; }); return out; }
  get settled() { return this.busy === 0 && !this.ready.length; }

  async loadCell(cx, cy, key) {
    const c = { cx, cy, key, loaded: false, detail: [null, null, null, null], lod1: [] }; this.cells.set(key, c); let r; try { r = await this.ask(this.wOf(cx, cy), { type: 'base', key }); } catch { c.failed = true; return; }
    const G = { ground: r.ground && geo(r.ground), props: r.props && geo(r.props), lod1: r.lod1.map((m) => m && geo(m)) }; if (r.water) { const b = (G.water = new THREE.BufferGeometry()); b.setAttribute('position', new THREE.BufferAttribute(r.water.pos, 3)); b.setIndex(new THREE.BufferAttribute(r.water.idx, 1)); const n = new Float32Array(r.water.pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; b.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }
    this.ready.push({ geos: [G.ground, G.props, ...G.lod1, G.water], run: () => {
      const g = new THREE.Group(); g.position.set((cx + 0.5) * CELL, 0, -(cy + 0.5) * CELL); g.updateMatrix(); g.matrixAutoUpdate = false; c.group = g; Object.assign(c, { trees: r.trees, parked: r.parked, edges: r.edges, poi: r.poi, lamps: r.lamps, foot: r.foot, urban: r.urban, surf: r.surf, relief: r.relief, sig: r.sig, spots: r.spots });
      if (G.ground) g.add(this.mesh(G.ground, this.mat, false)); if (G.props) g.add(this.mesh(G.props, this.mat)); c.lod1 = G.lod1.map((m) => { if (!m) return null; const o = this.mesh(m, this.mat, true, true); g.add(o); return o; });
      if (G.water) { const w = new THREE.Mesh(G.water, this.water); w.position.y = -1.5; g.add(w); c.water = true; }
      this.group.add(g); g.updateMatrixWorld(true); c.loaded = true; this.E.relight.add(c, this.cells); this.buildCollision(c); this.setMask(cx, cy, 255); this.lampsDirty = true; this.E.csm.dirty = true; for (const f of this.listeners) f('add', c);
    } });
  }
  async loadDetail(c, k) {
    c.detail[k] = {}; const r = await this.ask(this.wOf(c.cx, c.cy), { type: 'detail', key: c.key, q: k }).catch(() => null); if (!r) return;
    const M0 = r.mesh && geo(r.mesh), S0 = r.mesh && r.signs && r.sheets.length ? geo(r.signs) : null;
    this.ready.push({ geos: [M0, S0], run: () => { if (!c.loaded || !this.cells.has(c.key)) return false; const D = c.detail[k]; if (!D) return false; D.spots = r.spots; if (!r.mesh) { D.mesh = null; return; } D.mesh = this.mesh(M0, this.mat, true, true); c.group.add(D.mesh); D.mesh.updateMatrixWorld(true); if (S0 && (D.slots = this.signs.put(r.signs, r.sheets, () => { if (D.sign) D.sign.visible = true; }))) { D.sign = new THREE.Mesh(S0, this.signs.mat); D.sign.receiveShadow = true; D.sign.visible = false; D.sign.matrixAutoUpdate = false; c.group.add(D.sign); D.sign.updateMatrixWorld(true); } else if (S0) this.up.free(S0); if (c.lod1[k]) c.lod1[k].visible = false; } });
  }
  dropDetail(c, k) { const D = c.detail[k]; if (c.lod1[k]) c.lod1[k].visible = true; for (const o of [D.mesh, D.sign]) if (o) { o.removeFromParent(); this.up.free(o.geometry); } this.signs.drop(D.slots); c.detail[k] = null; }
  unload(key, c) { for (let k = 0; k < 4; k++) if (c.detail[k]) this.dropDetail(c, k); c.group.traverse((o) => this.up.free(o.geometry)); this.group.remove(c.group); this.cells.delete(key); this.setMask(c.cx, c.cy, 0); this.workers[this.wOf(c.cx, c.cy) % this.workers.length].postMessage({ type: 'drop', key }); this.lampsDirty = true; for (const f of this.listeners) f('remove', c); }
  setMask(cx, cy, v) { this.mask.image.data[(cy + 128) * 256 + cx + 128] = v; this.mask.needsUpdate = true; }

  loadFar() {
    if (this.farBusy) return; let bi = -1, bd = 16000; this.tiles.forEach(([x, y], i) => { const d = rectDist(this.pos.x, -this.pos.z, x * TILE, y * TILE, TILE); const T = this.farTiles.get(i); if (T) { if (d > 20000 && T.mesh) { T.mesh.removeFromParent(); this.up.free(T.mesh.geometry); this.farTiles.delete(i); } return; } if (d < bd) { bd = d; bi = i; } }); if (bi < 0) { this.farDone = true; return; }
    this.farDone = false; this.farBusy = true; this.farTiles.set(bi, {}); const min = bd > 9000 ? 26 : bd > 5000 ? 14 : 0;
    this.ask(bi, { type: 'far', i: bi, min }).then((r) => { const F = r.mesh && geo(r.mesh); this.ready.push({ geos: [F], run: () => { this.farBusy = false; if (!F) return; const m = this.mesh(F, this.farMat, false, true); m.receiveShadow = false; m.position.set((r.tx + 0.5) * TILE, 0, -(r.ty + 0.5) * TILE); m.updateMatrix(); m.userData = { cx: r.tx * 4 + 128, cy: r.ty * 4 + 128 }; this.group.add(m); m.updateMatrixWorld(true); this.farTiles.get(bi).mesh = m; } }); }).catch(() => { this.farBusy = false; });
  }

  // Lampadaires : grille de 128 × 128 cases de 16 m recentrée tous les 128 m
  updateLamps() {
    const ox = Math.floor(this.pos.x / 128) * 128 - 1024 + 64, oz = Math.floor(this.pos.z / 128) * 128 - 1024 + 64; if (!this.lampsDirty && U.lampOrg.value.x === ox && U.lampOrg.value.y === oz) return; this.lampsDirty = false; U.lampOrg.value.set(ox, oz); const d = lampTex.image.data; d.fill(0);
    for (const c of this.cells.values()) { if (!c.lamps) continue; const gx = (c.cx + 0.5) * CELL, gz = -(c.cy + 0.5) * CELL; for (let i = 0; i < c.lamps.length; i += 4) { const x = c.lamps[i] + gx, z = c.lamps[i + 2] + gz; const a = Math.floor((x - ox) / 16), b = Math.floor((z - oz) / 16); if (a < 0 || b < 0 || a > 127 || b > 127) continue; let k = (b * 256 + a * 2) * 4; if (d[k + 3]) k += 4; if (d[k + 3]) continue; d[k] = x; d[k + 1] = c.lamps[i + 1]; d[k + 2] = z; d[k + 3] = 1 + c.lamps[i + 3]; } } lampTex.needsUpdate = true;
  }

  // Collisions : arêtes des bâtiments dans une grille de 16 m
  buildCollision(c) { const m = (c.col = new Map()); c.foot.forEach(([h, p], id) => { const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1]; const s = [ax, az, bx, bz, h, id]; for (let x = Math.floor((Math.min(ax, bx) - 1) / 16); x <= Math.floor((Math.max(ax, bx) + 1) / 16); x++) for (let z = Math.floor((Math.min(az, bz) - 1) / 16); z <= Math.floor((Math.max(az, bz) + 1) / 16); z++) { const k = x * 1000 + z; let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(s); } } }); }
  /** repousse un cercle hors des murs ; renvoie true en cas de contact */
  collide(p, r, y) { let hit = false; const cx0 = Math.floor(p.x / CELL), cy0 = Math.floor(-p.z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = this.cells.get(`${cx0 + i}_${cy0 + j}`); if (!c?.col) continue; const gx = (c.cx + 0.5) * CELL, gz = -(c.cy + 0.5) * CELL; const lx = p.x - gx, lz = p.z - gz; if (Math.abs(lx) > 200 || Math.abs(lz) > 200) continue; for (const s of c.col.get(Math.floor(lx / 16) * 1000 + Math.floor(lz / 16)) ?? []) { if (y > s[4]) continue; const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1e-6; const px = p.x - gx, pz = p.z - gz; const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / l2)); const ex = px - s[0] - dx * t, ez = pz - s[1] - dz * t, d = Math.hypot(ex, ez); if (d < r && d > 1e-5) { p.x += (ex / d) * (r - d); p.z += (ez / d) * (r - d); hit = true; } } } return hit; }
  cellAt(x, z) { return this.cells.get(`${Math.floor(x / CELL)}_${Math.floor(-z / CELL)}`); }
  /** nature du sol (couche) sous un point, 255 si inconnu */
  surfAt(x, z) { const c = this.cellAt(x, z); if (!c?.surf) return 255; const i = Math.floor(x - c.cx * CELL), j = Math.floor(-z - c.cy * CELL); return c.surf[Math.min(255, Math.max(0, j)) * 256 + Math.min(255, Math.max(0, i))]; }
  /** hauteur roulable : tablier proche de y si l'on y est, sinon le sol */
  heightAt(x, z, y) { const k = this.surfAt(x, z); let g = k <= 1 ? 0 : k === 13 ? -1.5 : k === 255 ? 0 : 0.14; const c = this.cellAt(x, z); if (!c?.edges) return g; const px = x * 10, py = -z * 10; let best = null; for (const e of c.edges) { if (!e.h || e.c > 6) continue; for (let i = 0; i + 3 < e.p.length; i += 2) { const ax = e.p[i], ay = e.p[i + 1], dx = e.p[i + 2] - ax, dy = e.p[i + 3] - ay, l = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)); const d = Math.hypot(px - ax - dx * t, py - ay - dy * t) / 10; if (d > e.w / 2 + 0.3) continue; const h = (e.h[i / 2] * (1 - t) + e.h[i / 2 + 1] * t) / 100; if (h < y + 1.2 && (best === null || h > best)) best = h; } } return best !== null && best > g - 0.1 ? Math.max(best, g) : g; }
  /** point le plus proche sur une rue carrossable, avec son cap */
  snap(x, z) { const px = x * 10, py = -z * 10; let b = null; const c0 = Math.floor(x / CELL), c1 = Math.floor(-z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of this.cells.get(`${c0 + i}_${c1 + j}`)?.edges ?? []) { if (e.c > 6 || e.c < 2 || e.h) continue; for (let q = 0; q + 3 < e.p.length; q += 2) { const ax = e.p[q], ay = e.p[q + 1], dx = e.p[q + 2] - ax, dy = e.p[q + 3] - ay, l = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)); const d = Math.hypot(px - ax - dx * t, py - ay - dy * t) / 10 + (e.c === 6 ? 12 : 0); if (!b || d < b.d) b = { d, x: (ax + dx * t) / 10, z: -(ay + dy * t) / 10, dx: dx / Math.sqrt(l), dy: dy / Math.sqrt(l), w: e.w, o: e.o }; } } if (!b) return null; const off = b.o ? 0 : Math.min(2.2, b.w * 0.25); return { x: b.x - b.dy * off, z: b.z - b.dx * off, yaw: Math.atan2(-b.dx, b.dy), d: b.d }; }
  /** part chargée autour d'un point (0 à 1) */
  readyAround(p, r = 170) { let n = 0, ok = 0; const q = Math.min(r, this.E.q.detail * 0.7); for (let cx = Math.floor((p.x - r) / CELL); cx <= Math.floor((p.x + r) / CELL); cx++) for (let cy = Math.floor((-p.z - r) / CELL); cy <= Math.floor((-p.z + r) / CELL); cy++) { const k = `${cx}_${cy}`; if (!this.index.has(k)) continue; const c = this.cells.get(k); n++; if (c?.loaded) ok++; for (let i = 0; i < 4; i++) if (rectDist(p.x, -p.z, cx * CELL + (i & 1) * 128, cy * CELL + (i & 2 ? 0 : 128), 128) < q) { n++; if (c?.loaded && (!c.lod1[i] || c.detail[i]?.mesh !== undefined)) ok++; } } return n ? ok / n : 1; }
  /** rue la plus proche et rue suivante devant */
  streetAt(x, z, fx, fz) { const px = x * 10, py = -z * 10; let b = null, nx = null; const c0 = Math.floor(x / CELL), c1 = Math.floor(-z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of this.cells.get(`${c0 + i}_${c1 + j}`)?.edges ?? []) { if (!e.n || e.c > 7) continue; for (let q = 0; q + 3 < e.p.length; q += 2) { const ax = e.p[q], ay = e.p[q + 1], dx = e.p[q + 2] - ax, dy = e.p[q + 3] - ay, l = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)); const ex = ax + dx * t - px, ey = ay + dy * t - py, d = Math.hypot(ex, ey) / 10; if (d < 32 && (!b || d < b.d)) b = { d, n: e.n, e }; const f = (ex * fx - ey * fz) / 10; if (f > 6 && d < 160 && f > d * 0.86 && (!nx || d < nx.d || nx.n === b?.n)) if (!b || e.n !== b.n) nx = { d, n: e.n }; } } return { name: b ? this.names[b.n] : '', next: nx && nx.n !== b?.n ? this.names[nx.n] : '', edge: b?.e }; }
}
export const rectDist = (x, y, x0, y0, s) => Math.hypot(Math.max(x0 - x, 0, x - x0 - s), Math.max(y0 - y, 0, y - y0 - s));
