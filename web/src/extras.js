// Matières secondaires : eau, enseignes.
import * as THREE from 'three/webgpu';
import { Fn, varying, attribute, interleavedGradientNoise, max, screenCoordinate, screenUV, vec2, cameraPosition, cameraViewMatrix, float, fract, mix, normalize, positionGeometry, positionPrevious, positionWorld, smoothstep, texture, uniform, uv, vec3, vec4, mx_noise_float } from 'three/tsl';
import { U, lampAt } from './engine.js';
import { TOUCH } from './shared.js';

/** Miroir de l'eau : la ville et le ciel vus depuis une caméra retournée sous le plan, en résolution réduite. */
export class Mirror {
  constructor(E) { this.E = E; this.h = -1.5; this.rt = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType }); this.rt.texture.name = 'miroir'; this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(5); this.cam.matrixAutoUpdate = true; this.on = uniform(0); this.sz = new THREE.Vector2(); E.mirror = this; }
  render(active) { const { renderer, scene, camera } = this.E; this.on.value = active ? 1 : 0; if (!active) return; renderer.getDrawingBufferSize(this.sz); const w = Math.max(4, Math.round(this.sz.x * 0.42)), h = Math.max(4, Math.round(this.sz.y * 0.42)); if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h); const c = this.cam; c.fov = camera.fov; c.aspect = camera.aspect; c.near = 0.5; c.far = camera.far; c.updateProjectionMatrix(); const e = new THREE.Euler().setFromQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()), 'YXZ'); c.rotation.set(-e.x, e.y, -e.z, 'YXZ'); c.position.copy(camera.position); c.position.y = 2 * this.h - camera.position.y; c.updateMatrixWorld(); const old = renderer.getRenderTarget(), y = this.E.dome.position.y, tm = renderer.toneMapping; this.E.dome.position.copy(c.position); this.E.dome.updateMatrixWorld(); renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(this.rt); renderer.render(scene, c); renderer.setRenderTarget(old); renderer.toneMapping = tm; this.E.dome.position.copy(camera.position); this.E.dome.position.y = y; this.E.dome.updateMatrixWorld(); }
}
export function waterMaterial(E) {
  const mir = new Mirror(E); const m = new THREE.MeshBasicNodeMaterial(); const p = positionWorld.xz, t = U.time; const d = positionWorld.distance(cameraPosition); const k = smoothstep(700, 20, d).mul(0.85).add(0.15);
  const h = (q) => mx_noise_float(vec3(q.x.mul(0.35).add(t.mul(0.35)), q.y.mul(0.35), t.mul(0.22))).mul(0.5).add(mx_noise_float(vec3(q.x.mul(1.3), q.y.mul(1.3).sub(t.mul(0.5)), t.mul(0.4))).mul(0.2)).add(mx_noise_float(vec3(q.x.mul(0.06), q.y.mul(0.06).add(t.mul(0.05)), t.mul(0.1))).mul(0.9));
  m.colorNode = Fn(() => {
    const e = 0.18; const a = h(p), b = h(p.add(vec2(e, 0))), c = h(p.add(vec2(0, e))); const n = normalize(vec3(a.sub(b).div(e).mul(0.15).mul(k), 1, a.sub(c).div(e).mul(0.15).mul(k))).toVar(); const V = normalize(cameraPosition.sub(positionWorld)).toVar(); const F = float(0.03).add(float(0.97).mul(float(1).sub(n.dot(V).clamp(0, 1)).pow(5))).clamp(0, 0.92);
    const g = interleavedGradientNoise(screenCoordinate.xy.add(fract(t.mul(9.7)).mul(64).floor().mul(3.77))); const amp = float(0.9).div(d.mul(0.012).add(1)).add(0.05); const o = n.xz.mul(amp).mul(vec2(0.35, 0.9)); const base = vec2(screenUV.x, float(1).sub(screenUV.y)); const r = vec3(0).toVar(); for (let i = 0; i < 4; i++) { const s = g.add(i).div(4).sub(0.5); r.addAssign(texture(mir.rt.texture, base.add(vec2(o.x, o.y.add(s.mul(amp).mul(0.11)))).clamp(0.002, 0.998)).level(0).rgb.min(vec3(6))); } r.divAssign(4);
    const R = V.negate().reflect(n); const sky = mix(U.hor, U.zen, max(R.y, 0).pow(0.5)); const refl = mix(sky, r, mir.on); const deep = mix(vec3(0.014, 0.052, 0.058), vec3(0.03, 0.084, 0.082), mx_noise_float(vec3(p.mul(0.012), 0)).mul(0.5).add(0.5)).mul(U.hor.g.mul(1.1).add(U.sunCol.g.mul(U.sunN.y).mul(0.16))); const gl = max(R.dot(U.sunN), 0).pow(520).mul(2.2); const foam = smoothstep(0.45, 0.95, a.sub(0.55)).mul(k).mul(0.05); return deep.mul(float(1).sub(F)).add(refl.mul(F)).add(U.sunCol.mul(gl)).add(U.hor.mul(foam)); })(); return m;
}
/** Enseignes : une seule matière et un atlas commun de N couches de 1024 × 256, remplies directement sur la carte graphique. */
export class Signs {
  constructor(E, n = 72) {
    this.E = E; this.free = Array.from({ length: n }, (_, i) => n - 1 - i); const t = (this.tex = new THREE.DataArrayTexture(new Uint8Array(((1024 * 256 * 4) / (TOUCH ? 4 : 1)) * n), TOUCH ? 512 : 1024, TOUCH ? 128 : 256, n)); t.name = 'enseignes'; t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; E.renderer.initTexture(t); t.image.data = null; this.gpu = E.renderer.backend.get(t).texture;
    const m = (this.mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, alphaTest: 0.45 })); const c = texture(t, uv()).depth(varying(attribute('mat', 'vec4').x.mul(255)).round().toInt()); m.colorNode = c; m.emissiveNode = c.rgb.mul(U.night.mul(1.1).add(0.03)).add(c.rgb.mul(lampAt(vec3(0, 1, 0)).mul(0.4)));
  }
  /** réserve une couche par planche (pixels bruts, niveaux de détail à la suite) ; l'envoi se fait dans tick(), done() à la fin */
  put(g, sheets, done) {
    const n = sheets.length; if (this.free.length < n) return null; const s = Array.from({ length: n }, () => this.free.pop()); sheets.forEach((d, i) => (this.todo ??= []).push({ s: s[i], d, done: i === n - 1 ? done : null }));
    for (let v = 0; v < g.uv.length / 2; v++) { const l = Math.min(n - 1, Math.floor(g.uv[v * 2 + 1])); g.uv[v * 2 + 1] -= l; g.mat[v * 4] = s[l]; } return s;
  }
  /** envoie au plus n planches à la carte graphique */
  tick(n) { const q = this.E.renderer.backend.device.queue; while (n-- > 0 && this.todo?.length) { const { s, d, done } = this.todo.shift(); for (let l = 0, o = TOUCH ? 1024 * 256 * 4 : 0, w = TOUCH ? 512 : 1024, h = TOUCH ? 128 : 256; l < this.gpu.mipLevelCount && o < d.length; l++) { q.writeTexture({ texture: this.gpu, mipLevel: l, origin: [0, 0, s] }, d, { offset: o, bytesPerRow: w * 4, rowsPerImage: h }, [w, h]); o += w * h * 4; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } done?.(); } }
  drop(s) { if (!s) return; if (this.todo?.length) this.todo = this.todo.filter((t) => !s.includes(t.s)); this.free.push(...s); }
}

/** Pluie : traits instanciés dans une boîte qui suit la caméra. */
export class Rain {
  constructor(E) {
    const N = 5200, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const r = new Float32Array(N * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random(); g.setAttribute('rnd', new THREE.InstancedBufferAttribute(r, 4)); g.instanceCount = N; const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }); const rnd = attribute('rnd', 'vec4'), c = uniform(new THREE.Vector3()), a = uniform(0); this.c = c; this.a = a;
    m.positionNode = Fn(() => { const B = vec3(26, 16, 26); const fall = vec3(U.time.mul(1.2), U.time.mul(rnd.w.mul(3).add(12)).negate(), U.time.mul(0.4)); const q = fract(rnd.xyz.mul(B).add(fall).sub(c).div(B)).mul(B).sub(B.mul(0.5)).add(c); const view = normalize(q.sub(cameraPosition)); const side = normalize(view.cross(vec3(0, 1, 0))); const o = q.add(side.mul(positionGeometry.x.mul(0.0044))).add(vec3(-0.05, 0.62, -0.02).mul(positionGeometry.y)); positionPrevious.assign(o); return o; })(); m.colorNode = U.hor.mul(0.8).add(vec3(0.06)); m.opacityNode = a.mul(0.62).mul(float(1).sub(positionGeometry.y.mul(0.7))); this.m = new THREE.Mesh(g, m); this.m.frustumCulled = false; this.m.visible = false; this.m.layers.set(1); E.scene.add(this.m);
  }
  update(cam, k) { this.m.visible = k > 0.02 && cam.position.y < 400; this.a.value = k; this.c.value.copy(cam.position); }
}

/** Lampions à retrouver : papier rouge, armature dorée, pompon, lueur. */
export class Lanterns {
  constructor(E, finds) {
    this.finds = finds; this.E = E; const pts = []; for (let i = 0; i <= 16; i++) { const t = (i / 16) * Math.PI; const r = 0.08 + 0.3 * Math.sin(t) ** 0.72; pts.push(new THREE.Vector2(r * (i % 2 ? 1 : 0.965), -Math.cos(t) * 0.33)); } const paper = new THREE.LatheGeometry(pts, 28), gold = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 20), tas = new THREE.CylinderGeometry(0.028, 0.045, 0.3, 10), str = new THREE.CylinderGeometry(0.006, 0.006, 0.5, 5); const red = new THREE.MeshStandardNodeMaterial({ color: 0xc8230f, roughness: 0.7 }); red.emissiveNode = vec3(1, 0.09, 0.025).mul(U.night.mul(1.3).add(0.32)); const go = new THREE.MeshStandardNodeMaterial({ color: 0xd9a032, roughness: 0.35, metalness: 0.7 }); const halo = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }); const u = uv().sub(0.5).length(); halo.colorNode = vec3(1, 0.28, 0.1); halo.opacityNode = smoothstep(0.5, 0, u).pow(2.5).mul(U.night.mul(0.4).add(0.12)); this.pool = Array.from({ length: 4 }, () => { const g = new THREE.Group(); for (const [ge, m, y] of [[paper, red, 0], [gold, go, 0.34], [gold, go, -0.34], [tas, red, -0.52], [str, go, 0.6]]) { const o = new THREE.Mesh(ge, m); o.position.y = y; o.castShadow = o.receiveShadow = true; g.add(o); } const h = new THREE.Sprite(halo); h.scale.setScalar(2.6); g.add(h); g.visible = false; g.scale.setScalar(1.25); E.scene.add(g); return g; });
  }
  update(p, t, found) { const near = this.finds.filter((f) => !found.has(f.n)).map((f) => [Math.hypot(f.x - p.x, -f.y - p.z), f]).filter((a) => a[0] < 700).sort((a, b) => a[0] - b[0]); this.pool.forEach((g, i) => { const n = near[i]; g.visible = !!n; if (!n) return; g.position.set(n[1].x, 2.7 + Math.sin(t * 1.3 + n[1].x) * 0.12, -n[1].y); g.rotation.set(Math.sin(t * 1.1) * 0.06, t * 0.35, 0); }); return near[0]; }
}
