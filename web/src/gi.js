// Lumière indirecte. Un relief de 1 km de côté suit le joueur ; des sondes espacées de 4 m y lancent des rayons par tranches :
// part de ciel visible, soleil renvoyé par le sol et les façades, lueur des vitrines la nuit. Le même relief sert aux reflets des vitrages.
import * as THREE from 'three/webgpu';
import { positionWorld, renderGroup, sampler, texture, texture3D, uniform, wgsl, wgslFn } from 'three/tsl';
import { fillPoly } from './relief.js';
import { CELL } from './shared.js';

const NX = 128, NY = 12, W = 1024, SH = 512;
const data = (n) => { const t = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
const vol = () => { const t = new THREE.Storage3DTexture(NX, NX, NY); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.wrapR = THREE.ClampToEdgeWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.mipmapsAutoUpdate = false; return t; };
export const gi = { h: data(W), c: data(W), v0: vol(), v1: vol(), s: null, cen: uniform(new THREE.Vector2()).setGroup(renderGroup), amb: uniform(new THREE.Color(0.4, 0.5, 0.6)).setGroup(renderGroup), far: uniform(new THREE.Color()).setGroup(renderGroup), on: uniform(1).setGroup(renderGroup) };
gi.s = new THREE.StorageTexture(SH, SH); gi.s.format = THREE.RedFormat; gi.s.type = THREE.FloatType; gi.s.minFilter = gi.s.magFilter = THREE.NearestFilter; gi.s.wrapS = gi.s.wrapT = THREE.RepeatWrapping; gi.s.generateMipmaps = false; gi.s.mipmapsAutoUpdate = false;

const COMMON = `
fn rawAt(t: texture_2d<f32>, p: vec2<f32>) -> vec4<f32> { return textureLoad(t, vec2<i32>(floor(p)) & vec2<i32>(${W - 1}), 0); }
fn hOf(s: vec4<f32>) -> f32 { return (s.r * 65280.0 + s.g * 255.0) / 128.0; }
fn wallN(t: texture_2d<f32>, p: vec2<f32>, d: vec2<f32>) -> vec3<f32> { let g = vec2<f32>(hOf(rawAt(t, p + vec2<f32>(1.5, 0.0))) - hOf(rawAt(t, p - vec2<f32>(1.5, 0.0))), hOf(rawAt(t, p + vec2<f32>(0.0, 1.5))) - hOf(rawAt(t, p - vec2<f32>(0.0, 1.5)))); let l = length(g); if (l < 1.0) { let q = normalize(d + vec2<f32>(1e-5, 0.0)); return vec3<f32>(-q.x, 0.0, -q.y); } return vec3<f32>(-g.x / l, 0.0, -g.y / l); }
`;

const SHADOW = /* wgsl */ `
struct Pr { org: vec4<f32>, cen: vec4<f32>, sun: vec4<f32>, sunC: vec4<f32>, sky: vec4<f32>, misc: vec4<f32> }
@group(0) @binding(0) var<uniform> P: Pr;
@group(0) @binding(1) var tH: texture_2d<f32>;
@group(0) @binding(2) var oS: texture_storage_2d<r32float, write>;
${COMMON}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  let c0 = vec2<i32>(floor(P.cen.xy / 2.0)) - ${SH / 2}; let s = vec2<i32>(i32(g.x), i32(g.y) + i32(P.misc.w)); let w = c0 + ((s - c0) & vec2<i32>(${SH - 1})); let p = (vec2<f32>(w) + 0.5) * 2.0;
  let l = length(P.sun.xz); let d = P.sun.xz / max(l, 1e-4); let k = max(P.sun.y, 0.02) / max(l, 1e-4); var t = 2.0; var m = 0.0;
  for (var i = 0; i < 40; i++) { let q = p + d * t; if (any(abs(q - P.cen.xy) > vec2<f32>(500.0))) { break; } m = max(m, hOf(rawAt(tH, q)) - t * k); if (t * k > 300.0) { break; } t = t * 1.09 + 1.4; }
  textureStore(oS, vec2<i32>(s), vec4<f32>(m, 0.0, 0.0, 0.0));
}`;

const PROBES = /* wgsl */ `
struct Pr { org: vec4<f32>, cen: vec4<f32>, sun: vec4<f32>, sunC: vec4<f32>, sky: vec4<f32>, misc: vec4<f32> }
@group(0) @binding(0) var<uniform> P: Pr;
@group(0) @binding(1) var tH: texture_2d<f32>;
@group(0) @binding(2) var tC: texture_2d<f32>;
@group(0) @binding(3) var tS: texture_2d<f32>;
@group(0) @binding(4) var<storage, read_write> B: array<vec4<f32>>;
@group(0) @binding(5) var o0: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var o1: texture_storage_3d<rgba16float, write>;
${COMMON}
fn h1(p: f32) -> f32 { var x = fract(p * 0.1031); x *= x + 33.33; x *= x + x; return fract(x); }
fn yOf(l: i32) -> f32 { return max(0.6, 3.0 * (exp(0.406 * f32(l)) - 1.0)); }
fn seen(p: vec3<f32>, n: vec3<f32>) -> vec3<f32> { // lumière ambiante déjà connue près d'un point : rebonds suivants
  let g = vec2<i32>(floor(p.xz / 4.0)); if (any(abs(p.xz - P.cen.xy) > vec2<f32>(250.0))) { return P.sky.rgb * (0.5 + 0.5 * n.y); } let l = clamp(i32(round(log(1.0 + max(p.y, 0.0) / 3.0) / 0.406)), 0, ${NY - 1}); let s = g & vec2<i32>(${NX - 1}); let i = ((s.y * ${NX} + s.x) * ${NY} + l) * 3;
  let t = B[i + 2]; if (t.z < 0.05 || i32(t.x) != g.x || i32(t.y) != g.y) { return P.sky.rgb * 0.35; } let v = B[i]; let b = B[i + 1]; return P.sky.rgb * max(v.w + 2.0 * dot(v.xyz, n), 0.0) + b.rgb * clamp(1.0 - 2.0 * dot(v.xyz, n) / max(1.0 - v.w, 0.15), 0.0, 2.0);
}
fn shade(q: vec3<f32>, d: vec3<f32>, soil: bool) -> vec3<f32> {
  let s = rawAt(tH, q.xz); let c4 = rawAt(tC, q.xz); let c = c4.rgb * c4.rgb; var n = vec3<f32>(0.0, 1.0, 0.0); if (!soil && q.y < hOf(s) - 0.8) { n = wallN(tH, q.xz, d.xz); }
  let e = q + n * 1.6; let sh = textureLoad(tS, vec2<i32>(floor(e.xz / 2.0)) & vec2<i32>(${SH - 1}), 0).r; var lit = smoothstep(-0.6, 0.6, e.y - sh); if (soil && s.b > 0.0) { lit *= 0.25; }
  var L = c * (P.sunC.rgb * max(dot(n, P.sun.xyz), 0.0) * lit * 0.3183 + seen(e, n)); if (!soil) { L += vec3<f32>(1.0, 0.76, 0.5) * select(P.misc.x * 0.035, c4.a * P.misc.y, q.y < 4.6); } return L;
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3<u32>) {
  let N = ${NX * NX * NY}u; let id = i32(((g.x + u32(P.org.z)) % N) * 100003u % N); let l = id % ${NY}; let c = id / ${NY}; let sl = vec2<i32>(c % ${NX}, c / ${NX}); let o = vec2<i32>(P.org.xy); let gx = o + ((sl - o) & vec2<i32>(${NX - 1}));
  var p = vec3<f32>((f32(gx.x) + 0.5) * 4.0, yOf(l), (f32(gx.y) + 0.5) * 4.0); let at = vec3<i32>(sl, l); let i = id * 3; var w = 1.0;
  if (hOf(rawAt(tH, p.xz)) > p.y) { /* sonde dans un bâtiment : on la sort côté rue, avec peu de poids */ w = 0.0; for (var r = 2.0; r < 7.0; r += 2.0) { for (var k = 0; k < 8; k++) { let a = f32(k) * 0.7854; let q = p.xz + vec2<f32>(cos(a), sin(a)) * r; if (hOf(rawAt(tH, q)) < p.y) { p.x = q.x; p.z = q.y; w = 0.12; break; } } if (w > 0.0) { break; } } }
  if (w == 0.0) { B[i] = vec4<f32>(0.0); B[i + 1] = vec4<f32>(0.0); B[i + 2] = vec4<f32>(vec2<f32>(gx), 0.0, 0.0); textureStore(o0, at, vec4<f32>(0.0, 0.0, 0.0, 0.0006)); textureStore(o1, at, vec4<f32>(P.sky.rgb * 0.0002, 0.002)); return; }
  var v = vec4<f32>(0.0); var b = vec3<f32>(0.0); let R = i32(P.misc.z); let rot = h1(f32(id) * 0.37 + P.cen.w * 17.13); let sh0 = h1(f32(id) * 0.91 + P.cen.w * 5.7);
  for (var r = 0; r < R; r++) { let z = 1.0 - 2.0 * (f32(r) + sh0) / f32(R); let a = 6.28318 * fract(f32(r) * 0.6180340 + rot); let q = sqrt(max(0.0, 1.0 - z * z)); let d = vec3<f32>(cos(a) * q, z, sin(a) * q);
    let tg = select(1e9, p.y / max(-d.y, 1e-4), d.y < -1e-3); var t = 1.0; var pr = 0.0; var tr = 1.0; var hit = 0;
    for (var k = 0; k < 22; k++) { if (t > tg) { hit = 2; break; } let e = p + d * t; if (e.y > 300.0 || any(abs(e.xz - P.cen.xy) > vec2<f32>(440.0))) { break; } let s = rawAt(tH, e.xz); if (e.y < hOf(s)) { hit = 1; break; } if (s.b > 0.0 && e.y < s.b * 63.75 && e.y > s.a * 63.75) { tr *= exp(-0.2 * (t - pr)); } pr = t; t = t * 1.25 + 0.9; }
    if (hit == 0 && tg < 2000.0) { hit = 2; }
    let leaf = vec3<f32>(0.045, 0.075, 0.02) * (P.sunC.rgb * 0.12 + P.sky.rgb * 0.6); b += leaf * (1.0 - tr);
    if (hit == 0) { v += vec4<f32>(d, 1.0) * tr; } else if (hit == 2) { b += shade(p + d * min(tg, 400.0), d, true) * tr; } else { var x0 = pr; var x1 = t; for (var k = 0; k < 3; k++) { let m = 0.5 * (x0 + x1); let e = p + d * m; if (e.y < hOf(rawAt(tH, e.xz))) { x1 = m; } else { x0 = m; } } b += shade(p + d * x1, d, false) * tr; }
  }
  v /= f32(R); b /= f32(R); let old = B[i + 2]; var n = B[i + 1].w; if (old.z == 0.0 || i32(old.x) != gx.x || i32(old.y) != gx.y) { n = 0.0; } let k = max(1.0 / (n + 1.0), P.sky.w); v = mix(B[i], v, k); b = mix(B[i + 1].rgb, b, k);
  B[i] = v; B[i + 1] = vec4<f32>(b, min(n + 1.0, 60.0)); B[i + 2] = vec4<f32>(vec2<f32>(gx), w, 0.0); textureStore(o0, at, v * w); textureStore(o1, at, vec4<f32>(b * w, w));
}`;

export class Relight {
  constructor(E) {
    this.E = E; const r = E.renderer, d = (this.d = r.backend.device); for (const t of [gi.h, gi.c, gi.v0, gi.v1, gi.s]) r.initTexture(t); const raw = (t) => r.backend.get(t).texture; this.th = raw(gi.h); this.tc = raw(gi.c);
    this.ub = d.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.u2 = d.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.sb = d.createBuffer({ size: NX * NX * NY * 48, usage: GPUBufferUsage.STORAGE });
    const pipe = (code) => d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code }), entryPoint: 'main' } }); this.pS = pipe(SHADOW); this.pP = pipe(PROBES); const V = (t, o) => raw(t).createView(o);
    this.gS = d.createBindGroup({ layout: this.pS.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.u2 } }, { binding: 1, resource: V(gi.h) }, { binding: 2, resource: V(gi.s) }] });
    this.gP = d.createBindGroup({ layout: this.pP.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.ub } }, ...[gi.h, gi.c, gi.s].map((t, i) => ({ binding: i + 1, resource: V(t) })), { binding: 4, resource: { buffer: this.sb } }, { binding: 5, resource: V(gi.v0) }, { binding: 6, resource: V(gi.v1) }] });
    this.at = 0; this.n = 0; this.slot = new Map(); this.zero = new Uint8Array(CELL * CELL * 4); this.sunAt = new THREE.Vector3(); this.rows = 0; this.hot = 0; this.u = new Float32Array(24); this.last = new THREE.Vector3(1e9, 0, 0); this.rays = 32;
  }
  /** cellule arrivée : ses débords vont chez les voisines, les leurs chez elle */
  add(c, cells) { if (!c.relief) return; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { if (!i && !j) continue; const o = cells.get(`${c.cx + i}_${c.cy + j}`); if (!o?.relief || !o.loaded) continue; for (const [p, h, k, g] of o.relief.over) fillPoly(c.relief, p.map((v, q) => (q & 1 ? v - j * CELL : v + i * CELL)), h, k, g); if (c.relief.over.length) { for (const [p, h, k, g] of c.relief.over) fillPoly(o.relief, p.map((v, q) => (q & 1 ? v + j * CELL : v - i * CELL)), h, k, g); o.fresh = true; } } c.fresh = true; }
  update(pos, cells, boot) {
    const d = this.d, cx = Math.floor(pos.x / CELL + 0.5), cy = Math.floor(-pos.z / CELL + 0.5); let sent = 0; /* 4 × 4 cellules autour du joueur, rangées modulo 4 */
    for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) { const x = cx + i, y = cy + j, key = `${x}_${y}`, c = cells.get(key), ok = c?.loaded && c.relief; const sx = ((x % 4) + 4) % 4, sz = (((-y - 1) % 4) + 4) % 4, s = sz * 4 + sx, want = ok ? key : ''; if (this.slot.get(s) === want && !(ok && c.fresh)) continue; if (!boot && sent) continue; sent++; this.slot.set(s, want); if (ok) c.fresh = false; for (const [t, b] of [[this.th, ok ? c.relief.h : this.zero], [this.tc, ok ? c.relief.c : this.zero]]) d.queue.writeTexture({ texture: t, origin: [sx * CELL, sz * CELL] }, b, { bytesPerRow: CELL * 4 }, [CELL, CELL]); this.rows = 0; this.hot = 90; }
    const jump = this.last.distanceTo(pos) > 60; this.last.copy(pos); if (jump) { this.hot = 90; this.rows = 0; } const E = this.E, S = E.gi ?? null; if (!S) return; if (this.sunAt.distanceTo(S.sun) > 0.006) { this.sunAt.copy(S.sun); this.rows = 0; this.hot = Math.max(this.hot, 30); }
    gi.cen.value.set(pos.x, pos.z); const u = this.u; const full = boot || jump; const n = full ? NX * NX * NY : (E.q.probes ?? 8192); this.n++;
    u.set([Math.floor(pos.x / 4) - NX / 2, Math.floor(pos.z / 4) - NX / 2, this.at, n, pos.x, pos.z, 0, this.n % 997, S.sun.x, S.sun.y, S.sun.z, 0, S.sunC.r, S.sunC.g, S.sunC.b, 0, gi.amb.value.r, gi.amb.value.g, gi.amb.value.b, this.hot > 0 ? 0.3 : 0.06, S.night, S.glow, this.rays, this.rows]); if (this.hot) this.hot--;
    d.queue.writeBuffer(this.ub, 0, u); const e = d.createCommandEncoder(); if (this.rows < SH) { d.queue.writeBuffer(this.u2, 0, u); const p = e.beginComputePass(); p.setPipeline(this.pS); p.setBindGroup(0, this.gS); const k = full ? SH : 64; p.dispatchWorkgroups(SH / 8, k / 8); p.end(); this.rows += k; }
    const p = e.beginComputePass(); p.setPipeline(this.pP); p.setBindGroup(0, this.gP); p.dispatchWorkgroups(Math.ceil(n / 64)); p.end(); d.queue.submit([e.finish()]); this.at = (this.at + n) % (NX * NX * NY);
  }
}

const giFn = wgslFn(`
fn skyShare(t0: texture_3d<f32>, s0: sampler, t1: texture_3d<f32>, wp: vec3<f32>, n: vec3<f32>, cen: vec2<f32>, far: vec3<f32>) -> vec4<f32> {
  let p = wp + n * 2.0; let q = vec3<f32>(p.x / ${4 * NX}.0, p.z / ${4 * NX}.0, (log(1.0 + max(p.y, 0.0) / 3.0) / 0.406 + 0.5) / ${NY}.0); let e = abs(wp.xz - cen); let f = smoothstep(190.0, 240.0, max(e.x, e.y)) ;
  let open = max(0.5 + 0.5 * n.y, 0.18); let fa = mix(0.62, 1.0, smoothstep(0.0, 55.0, wp.y)); let fb = far * (1.0 - n.y) * 0.5; if (f >= 1.0) { return vec4<f32>(fb, fa); }
  let a = textureSampleLevel(t0, s0, q, 0.0); let b = textureSampleLevel(t1, s0, q, 0.0); let k = 1.0 / max(b.a, 1e-4); let v = a * k; let d = 2.0 * dot(v.xyz, n); let ao = clamp(max(v.w + d, 0.0) / open, 0.03, 1.15); let bo = b.rgb * k * clamp(1.0 - d / max(1.0 - v.w, 0.15), 0.0, 2.0);
  return mix(vec4<f32>(bo, ao), vec4<f32>(fb, fa), f);
}`);
/** rebonds (rgb, à multiplier par l'albédo) et part de ciel (a) pour une normale monde */
export const giAt = (N) => giFn({ t0: texture3D(gi.v0), s0: sampler(texture3D(gi.v0)), t1: texture3D(gi.v1), wp: positionWorld, n: N, cen: gi.cen, far: gi.far });

const reflectFn = wgslFn(`
fn cityReflect(tH: texture_2d<f32>, tC: texture_2d<f32>, tS: texture_2d<f32>, o: vec3<f32>, r: vec3<f32>, cen: vec2<f32>, sun: vec3<f32>, sunC: vec3<f32>, amb: vec3<f32>, sky: vec3<f32>, haze: vec3<f32>, night: f32, glow: f32) -> vec3<f32> {
  let tg = select(1e9, o.y / max(-r.y, 1e-4), r.y < -1e-3); var t = 2.4; var pr = 0.0; var hit = 0; var tr = 1.0; var gr = 0.0;
  for (var i = 0; i < 26; i++) { if (t > tg) { hit = 2; break; } let q = o + r * t; if (q.y > 300.0 || any(abs(q.xz - cen) > vec2<f32>(440.0))) { break; } let s = rawAt(tH, q.xz); if (q.y < hOf(s)) { hit = 1; break; } if (s.b > 0.0 && q.y < s.b * 63.75 && q.y > s.a * 63.75) { let k = exp(-0.3 * (t - pr)); gr += tr * (1.0 - k); tr *= k; } pr = t; t = t * 1.15 + 1.9; }
  let leaf = vec3<f32>(0.05, 0.085, 0.022) * (sunC * 0.2 + amb * 0.9); if (hit == 0) { return sky * tr + leaf * gr; }
  var x1 = min(t, tg); if (hit == 1) { var x0 = pr; for (var k = 0; k < 5; k++) { let m = 0.5 * (x0 + x1); let e = o + r * m; if (e.y < hOf(rawAt(tH, e.xz))) { x1 = m; } else { x0 = m; } } }
  let q = o + r * x1; let s = rawAt(tH, q.xz); let c4 = rawAt(tC, q.xz); var c = c4.rgb * c4.rgb; var n = vec3<f32>(0.0, 1.0, 0.0); let wall = hit == 1 && q.y < hOf(s) - 0.7; if (wall) { n = wallN(tH, q.xz, r.xz); }
  let e = q + n * 1.6; let sh = textureLoad(tS, vec2<i32>(floor(e.xz / 2.0)) & vec2<i32>(${SH - 1}), 0).r; let lit = smoothstep(-0.8, 0.8, e.y - sh) * select(1.0, 0.25, !wall && s.b > 0.0); var em = vec3<f32>(0.0);
  if (wall) { let g = vec2<f32>(dot(q.xz, vec2<f32>(-n.z, n.x)) / 3.1, q.y / 3.5); let f = fract(g); let bl = clamp(x1 / 260.0, 0.02, 1.0); let w = smoothstep(0.16, 0.16 + bl, f.x) * smoothstep(0.88, 0.88 - bl, f.x) * smoothstep(0.24, 0.24 + bl, f.y) * smoothstep(0.86, 0.86 - bl, f.y); let far = smoothstep(120.0, 330.0, x1); let ww = mix(w, 0.36, far); c = mix(c, vec3<f32>(0.03, 0.045, 0.06) + haze * 0.12, ww * 0.85); let k = fract(sin(dot(floor(g), vec2<f32>(12.99, 78.23))) * 43758.5); em = vec3<f32>(1.0, 0.74, 0.46) * night * ww * mix(step(k, 0.33), 0.33, far) * 0.42; if (q.y < 4.4) { let bay = floor(g.x * 0.62); let kb = fract(sin(bay * 91.7 + floor(n.x * 3.0)) * 43758.5); let gap = smoothstep(0.03, 0.12, abs(fract(g.x * 0.62) - 0.5) * 2.0 - 0.0) * smoothstep(4.3, 2.6, q.y); em = mix(vec3<f32>(1.0, 0.7, 0.4), vec3<f32>(0.75, 0.86, 1.0), step(0.7, kb)) * c4.a * glow * 0.62 * step(0.28, kb) * mix(gap, 0.6, far); } }
  var L = c * (sunC * max(dot(n, sun), 0.0) * lit * 0.3183 + amb * select(0.95, 0.55, wall)) + em; L = mix(L, haze, 1.0 - exp(-x1 * 0.0012)); return L * tr + leaf * gr;
}`, [wgsl(COMMON)]);
export const reflectAt = (r, sky, haze, U) => reflectFn({ tH: texture(gi.h), tC: texture(gi.c), tS: texture(gi.s), o: positionWorld, r, cen: gi.cen, sun: U.sunN, sunC: U.sunCol, amb: gi.amb, sky, haze, night: U.night, glow: U.glowK });
