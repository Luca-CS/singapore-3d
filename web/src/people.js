// Vie des rues : corps articulés (hanches, genoux, épaules, coudes, tête), marcheurs, joggeurs, cyclistes, gens attablés ou au travail, oiseaux.
import * as THREE from 'three/webgpu';
import { Fn, attribute, cameraViewMatrix, float, fract, mix, normalize, positionGeometry, positionPrevious, varying, vec3, vec4, wgsl, wgslFn } from 'three/tsl';
import { Mesh } from './mesh.js';
import { CELL, G, hash } from './shared.js';
import { lampAt } from './engine.js';
import { giAt } from './gi.js';
import { TAG, shutAt } from './hours.js';
import { face, helmet, scalp, veil } from './head.js';

// Matières (mat.x) : 0 couleur fixe, 10 haut, 11 bas, 12 peau, 13 cheveux, 14 tissu secondaire, 15 brillant fixe. Membres (mat.y) : voir PART.
const K = { fix: 0, top: 10, low: 11, skin: 12, hair: 13, acc: 14, gloss: 15 };
const PART = { body: 0, legL: 1, legR: 2, armL: 3, armR: 4, head: 5, skirt: 6, phone: 8, still: 10, wingL: 11, wingR: 12, crankL: 13, crankR: 14 };
export const POSE = { walk: 0, sit: 1, eat: 2, phone: 3, talk: 4, work: 5, look: 6, photo: 7, ride: 8, jog: 9, peck: 20, fly: 21 };

// ── Pose, commune aux positions et aux normales (w = 0) ──
const helpers = wgsl(`
fn turnZ(v: vec3<f32>, a: f32) -> vec3<f32> { let c = cos(a); let s = sin(a); return vec3<f32>(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
fn turnY(v: vec3<f32>, a: f32) -> vec3<f32> { let c = cos(a); let s = sin(a); return vec3<f32>(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
fn turnX(v: vec3<f32>, a: f32) -> vec3<f32> { let c = cos(a); let s = sin(a); return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
`);
const bodyPose = wgslFn(`
fn bodyPose(p: vec3<f32>, v0: vec3<f32>, w: f32, part: f32, ph: f32, pose: f32, amp: f32, sd: f32) -> vec3<f32> {
  var v = v0; let id = i32(round(pose)); let pt = i32(round(part)); if (pt == 10) { return v; }
  if (id >= 20) { // oiseau : picore au sol ou bat des ailes
    if (id == 21) { if (pt >= 11) { let s = select(-1.0, 1.0, pt == 11); v = turnX(v - vec3<f32>(0.0, 0.1, 0.03 * s) * w, -s * (0.25 + 0.95 * sin(ph))) + vec3<f32>(0.0, 0.1, 0.03 * s) * w; } return v; }
    if (pt >= 11) { let s = select(-1.0, 1.0, pt == 11); v = turnX(v - vec3<f32>(0.0, 0.1, 0.03 * s) * w, -s * 1.35) + vec3<f32>(0.0, 0.1, 0.03 * s) * w; }
    let k = smoothstep(0.35, 0.8, sin(ph * 1.7 + sd * 40.0)); return turnZ(v - vec3<f32>(0.0, 0.06, 0.0) * w, -0.75 * k) + vec3<f32>(0.0, 0.06, 0.0) * w;
  }
  if (pt >= 13) { let c = vec3<f32>(0.02, 0.29, 0.0) * w; let a = -ph; let q = v - c; return turnZ(q, a) + c; }
  let side = select(1.0, -1.0, pt == 2 || pt == 4); let f = ph + select(3.14159, 0.0, side > 0.0);
  var hip = 0.0; var knee = 0.03; var sh = 0.03; var el = 0.16; var lean = 0.0; var dy = 0.0; var hy = 0.35 * sin(ph * 0.31 + sd * 40.0); var hp = 0.03;
  if (id == 0) { let c = max(0.0, cos(f + 0.3)); hip = (0.02 + 0.44 * sin(f)) * amp; knee = 0.03 + (0.09 + 0.95 * c * c) * amp; sh = 0.03 - 0.4 * sin(f) * amp; el = 0.16 + (0.16 - 0.14 * sin(f)) * amp; dy = (0.012 * cos(2.0 * ph) - 0.028) * amp; lean = 0.03 * amp; hy = 0.22 * sin(ph * 0.17 + sd * 40.0); }
  else if (id == 9) { let c = max(0.0, cos(f + 0.4)); hip = 0.12 + 0.66 * sin(f); knee = 0.25 + 1.35 * c * c; sh = -0.1 - 0.62 * sin(f); el = 1.45; dy = 0.035 * abs(cos(ph)) - 0.05; lean = 0.13; hy = 0.0; }
  else if (id == 8) { hip = 1.28 + 0.36 * sin(f); knee = 1.32 - 0.5 * cos(f + 0.95); sh = 1.42; el = 0.22; lean = 0.42; dy = 0.075; hp = -0.3; hy = 0.12 * sin(ph * 0.1 + sd * 40.0); }
  else if (id == 1) { hip = 1.46; knee = 1.42 + 0.12 * side; dy = -0.36; sh = 0.5; el = 0.8 + 0.12 * sin(ph * 0.7 + side); lean = 0.05 + 0.03 * sin(ph * 0.5); hy = 0.6 * sin(ph * 0.4 + sd * 40.0); hp = 0.06 * sin(ph * 1.9); }
  else if (id == 2) { hip = 1.46; knee = 1.45; dy = -0.36; let k = smoothstep(0.35, 0.95, sin(ph * 1.15 + sd * 30.0)); if (side < 0.0) { sh = 0.62 + 0.18 * k; el = 1.0 + 0.95 * k; } else { sh = 0.66; el = 0.92; } lean = 0.14 - 0.03 * k; hp = 0.32 - 0.22 * k; hy = 0.25 * sin(ph * 0.23 + sd * 40.0); }
  else if (id == 3) { if (side < 0.0) { sh = 0.42; el = 1.72 + 0.04 * sin(ph * 5.0); } else { sh = 0.02; } hp = 0.42; hy = -0.08; }
  else if (id == 4) { let g = smoothstep(-0.2, 0.6, sin(ph * 0.45 + sd * 40.0)); if (side < 0.0) { sh = 0.2 + 0.22 * g * sin(ph * 2.3); el = 0.3 + g * (1.0 + 0.4 * sin(ph * 2.9)); } else { sh = 0.08; el = 0.3 + 0.5 * g; } hp = 0.05 + 0.07 * sin(ph * 2.2); hy = 0.25 * sin(ph * 0.6 + sd * 40.0); lean = 0.02 * sin(ph * 0.8); }
  else if (id == 5) { sh = 0.5 + 0.16 * sin(ph * 2.6 + side); el = 0.95 + 0.32 * sin(ph * 3.1 + side * 1.4); hp = 0.34; lean = 0.07; hy = 0.25 * sin(ph * 0.7); }
  else if (id == 6) { sh = -0.3; el = 0.62; hy = 0.6 * sin(ph * 0.35 + sd * 40.0); hp = 0.1; }
  else if (id == 7) { sh = 1.12; el = 0.92; hp = -0.05; hy = 0.0; }
  if (pt == 1 || pt == 2) { let H = vec3<f32>(0.0, 0.9, 0.085 * side) * w; let Q = vec3<f32>(0.0, 0.5, 0.085 * side) * w; v = turnZ(v - Q, -knee * smoothstep(0.57, 0.43, p.y)) + Q; v = turnZ(v - H, hip * smoothstep(0.98, 0.82, p.y)) + H; }
  else if (pt == 6) { let H = vec3<f32>(0.0, 0.9, 0.0) * w; var a = 0.0; if (id == 1 || id == 2) { a = 1.4; } else if (id == 0) { a = 0.1 * sin(ph + p.z * 6.0) * amp; } v = turnZ(v - H, a * smoothstep(0.96, 0.8, p.y)) + H; }
  else if (pt == 3 || pt == 4 || pt == 8) { let s2 = select(side, -1.0, pt == 8); if (pt == 8 && id != 3 && id != 7) { return vec3<f32>(0.0, 1.1, 0.0) * w; } let E = vec3<f32>(0.0, 1.1, 0.225 * s2) * w; let S = vec3<f32>(0.0, 1.37, 0.19 * s2) * w; var sh2 = sh; var el2 = el; if (pt == 8 && id == 3) { sh2 = 0.42; el2 = 1.72; } v = turnZ(v - E, el2 * smoothstep(1.17, 1.03, p.y)) + E; if (id == 5 || id == 7 || id == 2) { v = turnY(v - S, 0.28 * s2) + S; } v = turnZ(v - S, sh2 * smoothstep(1.46, 1.33, p.y)) + S; }
  else if (pt == 5) { let N = vec3<f32>(0.0, 1.49, 0.0) * w; v = turnY(turnZ(v - N, -hp), hy) + N; }
  if (pt == 0 || pt == 3 || pt == 4 || pt == 5 || pt == 8) { let H = vec3<f32>(0.0, 0.93, 0.0) * w; let k = select(1.0, smoothstep(0.86, 1.04, p.y), pt == 0); v = turnZ(v - H, -lean * k) + H; }
  if (id == 8) { v.x -= 0.2 * w; } v.y += dy * w; return v;
}`, [helpers]);

// ── Géométrie ──
class Body extends Mesh {
  constructor(lod) { super(4096); this.lod = lod; this.k = lod ? 6 : 18; this.p = 0; }
  at(p, f) { const o = this.p; this.p = p; f(); this.p = o; }
  /** anneaux elliptiques empilés [y, x, z, rayon avant, rayon latéral, teinte] */
  loft(R, c, mat, { k = this.k, sh = 1 } = {}) {
    if (this.lod && R.length > 5) R = R.filter((_, i) => i % 2 === 0 || i === R.length - 1); const n = R.length; this.grow((k + 1) * n, k * n * 6); const q = this.n;
    for (let i = 0; i < n; i++) { const [y, x, z, a, b, l = 1] = R[i], P = R[Math.max(0, i - 1)], Q = R[Math.min(n - 1, i + 1)]; const dy = Q[0] - P[0] || 1e-3, dr = (Q[3] + Q[4] - P[3] - P[4]) / 2, dx = Q[1] - P[1]; const g = Math.max(0, Math.min(255, Math.round(255 * l * sh)));
      const col = c === 0xffffff ? (g << 16) | (g << 8) | g : (Math.round(((c >> 16) & 255) * l) << 16) | (Math.round(((c >> 8) & 255) * l) << 8) | Math.round((c & 255) * l);
      for (let j = 0; j <= k; j++) { const t = (j / k) * Math.PI * 2, u = Math.cos(t), v = Math.sin(t); let nx = u / Math.max(a, 1e-3), nz = v / Math.max(b, 1e-3); const e = Math.hypot(nx, nz) || 1; nx /= e; nz /= e; const s = Math.sign(dy); let ny = (-(dr + dx * u) / Math.abs(dy)) * s; ny = Math.max(-3, Math.min(3, ny)); const h = Math.hypot(1, ny); this.v(x + u * a, y, z + v * b, nx / h, ny / h, nz / h, 0, 0, col, mat, this.p); } }
    const up = R[n - 1][0] > R[0][0]; for (let i = 0; i < n - 1; i++) for (let j = 0; j < k; j++) { const a = q + i * (k + 1) + j, b = a + k + 1; up ? (this.tri(a, b, a + 1), this.tri(a + 1, b, b + 1)) : (this.tri(a, a + 1, b), this.tri(a + 1, b + 1, b)); }
  }
  bx(x0, x1, y0, y1, z0, z1, c, mat) { this.box((x0 + x1) / 2, (z0 + z1) / 2, y0, y1, Math.abs(x1 - x0) / 2, Math.abs(z1 - z0) / 2, 0, c, mat, this.p, 0, 0, true); }
  rod(pts, r, c, mat, k = 5) { this.tube(pts, r, this.lod ? 3 : k, c, mat, this.p); }
}
const W = 0xffffff;
function torso(m, f, { long = 0, col = W, mat = K.top } = {}) {
  const R = f ? [[0.86 - long, 0, 0, 0.115 + long * 0.1, 0.165 + long * 0.12, 0.72], [0.93, 0, 0, 0.108, 0.16, 0.85], [1.03, 0, 0, 0.09, 0.128, 0.95], [1.13, 0.005, 0, 0.098, 0.14], [1.24, 0.018, 0, 0.118, 0.158], [1.32, 0.01, 0, 0.105, 0.165], [1.38, 0, 0, 0.085, 0.165], [1.425, -0.005, 0, 0.066, 0.12], [1.45, -0.005, 0, 0.056, 0.066, 0.8]]
    : [[0.86 - long, 0, 0, 0.118, 0.165, 0.72], [0.94, 0, 0, 0.118, 0.163, 0.86], [1.04, 0.005, 0, 0.115, 0.158, 0.95], [1.15, 0.008, 0, 0.12, 0.168], [1.27, 0.008, 0, 0.125, 0.185], [1.35, 0, 0, 0.11, 0.198], [1.405, -0.005, 0, 0.085, 0.18], [1.445, -0.008, 0, 0.068, 0.11], [1.47, -0.005, 0, 0.06, 0.068, 0.8]];
  m.loft(R, col, mat); m.loft([[1.42, -0.008, 0, 0.05, 0.05, 0.7], [1.48, 0, 0, 0.047, 0.047, 0.8], [1.535, 0.008, 0, 0.047, 0.045, 0.75]], W, K.skin, { k: m.lod ? 5 : 14 });
}
/** tablier : pan de tissu posé sur le buste, bretelle autour du cou */
function apron(m) {
  const T = [[0.88, 0, 0.12, 0.166, 1.75], [0.96, 0.001, 0.118, 0.163, 1.7], [1.04, 0.005, 0.115, 0.158, 1.6], [1.12, 0.007, 0.119, 0.165, 1.25], [1.2, 0.008, 0.1225, 0.177, 0.85], [1.27, 0.008, 0.125, 0.185, 0.66], [1.34, 0.001, 0.1115, 0.1965, 0.56]], k = m.lod ? 6 : 16; m.grow(T.length * (k + 1), (T.length - 1) * k * 6); const q = m.n;
  for (const [y, x, a, b, A] of T) for (let i = 0; i <= k; i++) { const t = ((i / k) * 2 - 1) * A, c = Math.cos(t), z = Math.sin(t), l = Math.hypot(c / a, z / b); m.v(x + c * (a + 0.011), y, z * (b + 0.011), c / a / l, 0, z / b / l, 0, 0, 0xffffff, K.acc, PART.body); }
  for (let i = 0; i < T.length - 1; i++) for (let j = 0; j < k; j++) { const a = q + i * (k + 1) + j, b = a + k + 1; m.tri(a, b, a + 1); m.tri(a + 1, b, b + 1); }
  if (!m.lod) for (const s of [1, -1]) { m.rod([[0.1, 1.335, s * 0.095], [0.075, 1.41, s * 0.08], [0.02, 1.462, s * 0.062], [-0.05, 1.47, s * 0.03]], 0.0055, W, K.acc, 4); }
}
function head(m, { hair = 'court', glasses = false, cap = 0, grey = 0 } = {}) {
  m.at(PART.head, () => {
    const near = !m.lod, girl = hair !== 'court' ? 1 : 0; if (near) face(m, K, PART.head, girl, grey ? 0x8a8782 : 0x1d1613); else m.loft([[1.49, 0.034, 0, 0.03, 0.03, 0.75], [1.51, 0.03, 0, 0.058, 0.047, 0.85], [1.55, 0.02, 0, 0.079, 0.063], [1.6, 0.012, 0, 0.09, 0.073], [1.65, 0.006, 0, 0.094, 0.076], [1.695, 0.002, 0, 0.08, 0.066], [1.725, 0, 0, 0.03, 0.03]], W, K.skin);
    const H = grey || W, hm = grey ? K.fix : K.hair;
    if (hair === 'voile' && near) { veil(m, K.acc, PART.head); m.loft([[1.28, 0.005, 0, 0.15, 0.185, 0.8], [1.36, 0.002, 0, 0.125, 0.172, 0.88], [1.43, 0.004, 0, 0.092, 0.115, 0.85], [1.475, 0.008, 0, 0.076, 0.076, 0.86], [1.505, 0.008, 0, 0.074, 0.066, 0.9]], W, K.acc); }
    else if (hair === 'voile') { m.loft([[1.3, 0.005, 0, 0.14, 0.175, 0.8], [1.38, 0, 0, 0.12, 0.165, 0.9], [1.45, -0.005, 0, 0.088, 0.105, 0.85], [1.52, -0.006, 0, 0.086, 0.088], [1.6, -0.014, 0, 0.1, 0.09], [1.66, -0.01, 0, 0.106, 0.092], [1.72, -0.008, 0, 0.08, 0.072], [1.752, -0.008, 0, 0.02, 0.02]], W, K.acc); m.loft([[1.505, 0.055, 0, 0.04, 0.042, 0.8], [1.55, 0.032, 0, 0.076, 0.056], [1.61, 0.022, 0, 0.088, 0.064], [1.665, 0.02, 0, 0.08, 0.058], [1.69, 0.03, 0, 0.04, 0.03, 0.85]], W, K.skin); }
    else {
      if (near) scalp(m, H, hm, PART.head, cap ? 0.004 : hair === 'court' ? 0.011 : hair === 'long' ? 0.015 : 0.009); else m.loft([[1.545, -0.045, 0, 0.05, 0.06, 0.8], [1.59, -0.026, 0, 0.078, 0.077, 0.9], [1.64, -0.018, 0, 0.09, 0.083], [1.685, -0.004, 0, 0.1, 0.083], [1.725, -0.004, 0, 0.078, 0.066], [1.75, -0.008, 0, 0.02, 0.02]], H, hm);
      if (hair === 'long') m.loft([[1.27, -0.095, 0, 0.022, 0.07, 0.8], [1.38, -0.09, 0, 0.038, 0.092], [1.5, -0.06, 0, 0.055, 0.092], [1.6, -0.035, 0, 0.08, 0.088], [1.68, -0.02, 0, 0.085, 0.084]], H, hm);
      if (hair === 'queue') m.rod([[-0.09, 1.665, 0], [-0.145, 1.63, 0], [-0.15, 1.52, 0], [-0.135, 1.4, 0]], [0.03, 0.036, 0.03, 0.008], H, hm, 7);
      if (hair === 'chignon') m.loft([[1.63, -0.12, 0, 0.02, 0.02], [1.665, -0.122, 0, 0.042, 0.045], [1.705, -0.118, 0, 0.02, 0.02]], H, hm);
      if (cap === 1) { m.loft([[1.662, 0, 0, 0.106, 0.09, 0.9], [1.71, -0.002, 0, 0.098, 0.083], [1.75, -0.006, 0, 0.055, 0.048], [1.762, -0.006, 0, 0.012, 0.012]], W, K.acc); m.loft([[1.655, 0.1, 0, 0.09, 0.07, 0.75], [1.668, 0.085, 0, 0.085, 0.07]], W, K.acc); }
      if (cap === 2) m.loft([[1.655, 0, 0, 0.105, 0.09], [1.72, 0, 0, 0.1, 0.086], [1.775, -0.01, 0, 0.09, 0.08], [1.785, -0.01, 0, 0.02, 0.02]], 0xf1efe8, K.fix);
      if (cap === 3 && near) helmet(m, W, K.acc, PART.head); else if (cap === 3) { m.loft([[1.645, -0.005, 0, 0.118, 0.1, 0.8], [1.7, -0.01, 0, 0.122, 0.1], [1.752, -0.012, 0, 0.09, 0.075], [1.785, -0.015, 0, 0.02, 0.02]], W, K.acc); }
    }
    if (m.lod) return;
    for (const s of [1, -1]) m.loft([[1.584, -0.004, s * 0.074, 0.009, 0.005, 0.85], [1.592, -0.006, s * 0.077, 0.013, 0.007, 0.92], [1.61, -0.008, s * 0.0795, 0.016, 0.0085, 0.95], [1.628, -0.01, s * 0.08, 0.018, 0.0085], [1.64, -0.011, s * 0.0785, 0.013, 0.0065, 0.92]], W, K.skin, { k: 10 });
    if (glasses) { for (const s of [1, -1]) m.rod(Array.from({ length: 19 }, (_, i) => [0.099, 1.621 + Math.sin(i * 0.349) * 0.017, s * 0.032 + Math.cos(i * 0.349) * 0.021]), 0.0022, 0x15161a, K.fix, 4); m.bx(0.099, 0.103, 1.624, 1.627, -0.012, 0.012, 0x15161a, K.fix); for (const s of [1, -1]) m.bx(-0.012, 0.1, 1.625, 1.629, s * 0.053, s * 0.0565, 0x15161a, K.fix); }
  });
}
function arms(m, sleeve, { hold = false, slim = 1, col = W, mat = K.top } = {}) {
  for (const s of [1, -1]) m.at(s > 0 ? PART.armL : hold ? PART.body : PART.armR, () => {
    if (hold && s < 0) { m.loft([[1.21, 0.02, -0.215, 0.052, 0.05, 0.8], [1.3, 0, -0.205, 0.055, 0.052], [1.4, -0.005, -0.17, 0.055, 0.05]], col, mat); m.rod([[0.0, 1.32, -0.205], [0.06, 1.13, -0.2], [0.2, 1.24, -0.14], [0.225, 1.27, -0.13]], [0.04, 0.036, 0.026, 0.03], W, K.skin, 8); return; }
    const y1 = sleeve, z = (y) => s * (0.183 + (1.4 - y) * 0.09); const q = slim; const S = [[y1, 0, z(y1), 0.05 * q, 0.047 * q, 0.75]]; if (y1 < 1.05) S.push([1.1, 0, z(1.1), 0.045 * q, 0.043 * q, 0.95]); if (y1 < 1.2) S.push([1.22, 0, z(1.22), 0.05 * q, 0.047 * q]); S.push([1.32, 0, s * 0.196, 0.056 * q, 0.052 * q], [1.375, -0.003, s * 0.176, 0.052, 0.046], [1.408, -0.004, s * 0.15, 0.04, 0.034], [1.425, -0.004, s * 0.115, 0.02, 0.018]); if (y1 < 1.35) m.loft(S, col, mat); else m.loft([[1.3, 0, s * 0.198, 0.045 * q, 0.043 * q], [1.38, 0, s * 0.178, 0.05, 0.045], [1.42, 0, s * 0.14, 0.035, 0.03]], W, K.skin);
    const A = [[0.865, 0.004, z(0.865), 0.024, 0.02], [0.93, 0.002, z(0.93), 0.029, 0.027], [1.0, 0, z(1.0), 0.035, 0.033], [1.1, 0, z(1.1), 0.035, 0.034], [1.18, 0, z(1.18), 0.039, 0.037], [1.32, 0, z(1.32), 0.042, 0.04, 0.85]].filter((r) => r[0] < y1 + 0.03 || y1 >= 1.35); if (A.length > 1) m.loft(A, W, K.skin, { k: m.lod ? 5 : 14 });
    m.loft([[0.685, 0.02, z(0.75), 0.012, 0.007], [0.715, 0.018, z(0.75), 0.028, 0.012], [0.77, 0.012, z(0.78), 0.04, 0.017], [0.82, 0.008, z(0.82), 0.036, 0.019], [0.872, 0.004, z(0.865), 0.024, 0.02]], W, K.skin, { k: m.lod ? 5 : 8 }); if (!m.lod) m.rod([[0.02, 0.84, z(0.84)], [0.05, 0.8, z(0.8) - s * 0.012], [0.055, 0.755, z(0.78) - s * 0.016]], [0.012, 0.011, 0.006], W, K.skin, 5);
    if (s > 0 && !m.lod) m.loft([[0.88, 0.004, z(0.88), 0.029, 0.026], [0.905, 0.003, z(0.9), 0.031, 0.028]], 0x202225, K.gloss, { k: 8 });
  });
  m.at(PART.phone, () => m.bx(0.045, 0.054, 0.69, 0.83, -0.29, -0.215, 0x101216, K.gloss));
}
function legs(m, kind, { shoe = 0x2a2b2d, slim = 1 } = {}) {
  for (const s of [1, -1]) m.at(s > 0 ? PART.legL : PART.legR, () => {
    const z = s * 0.082, q = slim; const cut = kind === 'short' ? 0.55 : kind === 'jupe' ? 0.99 : 0.075;
    if (kind === 'long') m.loft([[0.06, 0.0, z, 0.058, 0.052, 0.7], [0.12, -0.002, z, 0.053, 0.05, 0.85], [0.3, -0.008, z, 0.057 * q, 0.053 * q], [0.46, 0, z, 0.058 * q, 0.056 * q, 0.93], [0.56, 0.004, z, 0.064 * q, 0.06 * q], [0.74, 0.004, z, 0.077, 0.074], [0.86, 0, z, 0.095, 0.082, 0.8], [0.95, 0, s * 0.07, 0.105, 0.088, 0.75]], W, K.low);
    if (kind === 'short') m.loft([[0.53, 0.004, z, 0.083, 0.078, 0.65], [0.6, 0.004, z, 0.08, 0.076], [0.74, 0.004, z, 0.084, 0.079], [0.86, 0, z, 0.098, 0.084, 0.85], [0.95, 0, s * 0.07, 0.107, 0.09, 0.8]], W, K.low);
    if (kind !== 'long') m.loft([[0.065, -0.002, z, 0.033, 0.031, 0.9], [0.14, -0.002, z, 0.034, 0.031], [0.24, -0.012, z, 0.046, 0.043], [0.34, -0.014, z, 0.054, 0.049], [0.44, -0.002, z, 0.047, 0.045], [0.5, 0.004, z, 0.05, 0.048], [0.62, 0.002, z, 0.064, 0.06], ...(kind === 'jupe' ? [[0.8, 0, z, 0.078, 0.072, 0.7]] : [])], W, K.skin); void cut;
    if (shoe === 1) { m.loft([[0.0, 0.05, z, 0.128, 0.046], [0.018, 0.05, z, 0.128, 0.046]], 0x24262b, K.fix, { k: m.lod ? 6 : 10 }); m.loft([[0.018, 0.05, z, 0.115, 0.039], [0.04, 0.045, z, 0.105, 0.038], [0.07, 0.01, z, 0.055, 0.034], [0.1, 0, z, 0.034, 0.031]], W, K.skin, { k: m.lod ? 6 : 10 }); if (!m.lod) m.rod([[0.12, 0.03, z], [0.07, 0.066, z - 0.03], [0.02, 0.05, z - 0.036]], 0.006, 0x24262b, K.fix, 4); }
    else { m.loft([[0.0, 0.045, z, 0.13, 0.046, 0.55], [0.022, 0.045, z, 0.132, 0.047, 0.8], [0.05, 0.042, z, 0.122, 0.044], [0.078, 0.012, z, 0.075, 0.04], [0.105, -0.002, z, 0.045, 0.038]], shoe, K.fix, { k: m.lod ? 6 : 10 }); if (shoe > 0xb00000) m.loft([[0.0, 0.045, z, 0.134, 0.048], [0.02, 0.045, z, 0.135, 0.049]], 0xe8e6e0, K.fix, { k: m.lod ? 6 : 10 }); }
  });
}
const skirt = (m, y0, a, b, mat = K.low) => m.at(PART.skirt, () => m.loft([[y0, 0.005, 0, a, b, 0.72], [y0 + 0.02, 0.005, 0, a, b, 0.95], [(y0 + 0.92) / 2, 0.003, 0, (a + 0.115) / 2 + 0.012, (b + 0.165) / 2 + 0.012], [0.84, 0, 0, 0.125, 0.172], [0.93, 0, 0, 0.112, 0.162], [1.0, 0, 0, 0.096, 0.138, 0.85]], W, mat));
function bike(m, col, still = PART.still) {
  m.at(still, () => { const k = m.lod ? 9 : 18; for (const x of [-0.52, 0.52]) { m.rod(Array.from({ length: k + 1 }, (_, i) => [x + Math.cos((i / k) * 6.2832) * 0.325, 0.335 + Math.sin((i / k) * 6.2832) * 0.325, 0]), 0.019, 0x1c1d1f, K.fix); if (!m.lod) for (let i = 0; i < 7; i++) { const a = i * 0.8976; m.rod([[x, 0.335, 0], [x + Math.cos(a) * 0.31, 0.335 + Math.sin(a) * 0.31, 0]], 0.003, 0xb8bcbe, K.gloss, 3); } }
    m.rod([[-0.52, 0.335, 0], [0.02, 0.29, 0], [0.4, 0.75, 0]], 0.018, col, K.gloss); m.rod([[0.02, 0.29, 0], [-0.17, 0.86, 0]], 0.017, col, K.gloss); m.rod([[-0.13, 0.76, 0], [0.38, 0.8, 0], [0.52, 0.335, 0]], 0.017, col, K.gloss); m.rod([[-0.52, 0.335, 0], [-0.14, 0.76, 0]], 0.012, col, K.gloss); m.rod([[0.38, 0.8, 0], [0.36, 0.97, 0]], 0.014, 0x9fa3a6, K.gloss); m.rod([[0.3, 0.98, 0.29], [0.4, 0.97, 0.1], [0.4, 0.97, -0.1], [0.3, 0.98, -0.29]], 0.014, 0x2a2c2e, K.fix); m.loft([[0.86, -0.19, 0, 0.13, 0.07], [0.905, -0.2, 0, 0.14, 0.08], [0.92, -0.2, 0, 0.1, 0.05]], 0x1b1c1e, K.fix, { k: 8 }); });
  for (const [p, s] of [[PART.crankL, 1], [PART.crankR, -1]]) m.at(p, () => { m.rod([[0.02, 0.29, s * 0.06], [0.02, 0.29 + s * 0.17, s * 0.075]], 0.01, 0x8b8f92, K.gloss, 4); });
}
const bag = (m, x0, x1, y0, y1, w, c, mat = K.fix) => { m.loft([[y0, (x0 + x1) / 2, 0, (x1 - x0) / 2, w * 0.92, 0.75], [y0 + 0.05, (x0 + x1) / 2, 0, (x1 - x0) / 2 + 0.01, w], [y1 - 0.08, (x0 + x1) / 2, 0, (x1 - x0) / 2, w * 0.96], [y1, (x0 + x1) / 2 + 0.02, 0, (x1 - x0) / 4, w * 0.6, 0.9]], c, mat, { k: m.lod ? 6 : 10 }); };

/** 0 chemise, 1 short et tongs, 2 jupe et cabas, 3 voile, 4 short et queue de cheval, 5 sac à dos, 6 ombrelle, 7 cuisinier, 8 oncle, 9 robe, 10 cycliste, 11 livreur */
const LOOKS = [
  (m) => { torso(m, 0); head(m, { glasses: true }); arms(m, 1.17); legs(m, 'long', { shoe: 0x1b1715 }); m.bx(0.112, 0.121, 0.93, 0.965, -0.02, 0.02, 0xb9bcbe, K.gloss); },
  (m) => { torso(m, 0, { long: 0.05 }); head(m); arms(m, 1.2); legs(m, 'short', { shoe: 1 }); },
  (m) => { torso(m, 1); head(m, { hair: 'long' }); arms(m, 1.25, { slim: 0.86 }); legs(m, 'jupe', { shoe: 0x5b2f2a }); skirt(m, 0.5, 0.14, 0.19); m.loft([[0.74, -0.02, 0.27, 0.13, 0.045, 0.8], [0.98, -0.02, 0.255, 0.15, 0.05]], W, K.acc, { k: 8 }); m.rod([[-0.08, 0.97, 0.25], [-0.02, 1.41, 0.14], [0.06, 0.97, 0.25]], 0.008, 0x4a3a2c, K.fix, 4); },
  (m) => { torso(m, 1, { long: 0.2 }); head(m, { hair: 'voile' }); arms(m, 0.89, { slim: 0.92 }); legs(m, 'jupe', { shoe: 0x33302e }); skirt(m, 0.13, 0.14, 0.17); },
  (m) => { torso(m, 1); head(m, { hair: 'queue' }); arms(m, 1.23, { slim: 0.86 }); legs(m, 'short', { shoe: 0xe6e3dd }); },
  (m) => { torso(m, 0, { long: 0.03 }); head(m, { cap: 1 }); arms(m, 1.2); legs(m, 'short', { shoe: 0xd8d6d0 }); bag(m, -0.33, -0.12, 0.98, 1.44, 0.16, W, K.acc); for (const s of [1, -1]) m.rod([[-0.1, 1.42, s * 0.1], [0.06, 1.42, s * 0.105], [0.135, 1.28, s * 0.11], [0.09, 1.06, s * 0.14], [-0.08, 1.0, s * 0.14]], 0.014, 0x25282b, K.fix, 4); },
  (m) => { torso(m, 1); head(m, { hair: 'long' }); arms(m, 1.24, { slim: 0.86, hold: true }); legs(m, 'jupe', { shoe: 0x2d2a2b }); skirt(m, 0.42, 0.17, 0.21, K.top); m.rod([[0.225, 1.18, -0.13], [0.2, 2.06, -0.1]], 0.008, 0x3a3c3e, K.fix, 4); const k = m.lod ? 8 : 16; m.loft([[1.86, 0.19, -0.1, 0.56, 0.56, 0.9], [1.95, 0.19, -0.1, 0.46, 0.46], [2.04, 0.195, -0.1, 0.25, 0.25], [2.075, 0.2, -0.1, 0.02, 0.02]], W, K.acc, { k }); m.loft([[2.06, 0.2, -0.1, 0.02, 0.02, 0.5], [2.03, 0.195, -0.1, 0.25, 0.25, 0.5], [1.94, 0.19, -0.1, 0.46, 0.46, 0.55], [1.86, 0.19, -0.1, 0.56, 0.56, 0.6]], W, K.acc, { k }); },
  (m) => { torso(m, 0, { col: 0xf0eee8, mat: K.fix }); head(m, { cap: 2 }); arms(m, 1.2, { col: 0xf0eee8, mat: K.fix }); legs(m, 'long', { shoe: 0x1c1c1e }); apron(m); skirt(m, 0.5, 0.135, 0.175, K.acc); },
  (m) => { torso(m, 0, { long: 0.1 }); head(m, { glasses: true, grey: 0xa9a7a2 }); arms(m, 1.18); legs(m, 'long', { shoe: 0x3a2c22 }); },
  (m) => { torso(m, 1); head(m, { hair: 'chignon' }); arms(m, 1.4, { slim: 0.84 }); legs(m, 'jupe', { shoe: 0xe0d6c8 }); skirt(m, 0.4, 0.17, 0.22, K.top); },
  (m) => { bike(m, 0x2d6f8a); torso(m, 0); head(m, { cap: 3 }); arms(m, 1.2); legs(m, 'short', { shoe: 0xe0ded8 }); },
  (m) => { bike(m, 0x2f3336); torso(m, 0, { col: 0x1d9b57, mat: K.fix }); head(m, { cap: 3 }); arms(m, 0.92, { col: 0x1d9b57, mat: K.fix }); legs(m, 'long', { shoe: 0x26282b }); m.at(PART.still, () => { m.bx(-0.82, -0.34, 0.86, 1.3, -0.24, 0.24, 0x1d9b57, K.fix); m.bx(-0.825, -0.335, 1.16, 1.2, -0.245, 0.245, 0xe9e7e0, K.fix); m.rod([[-0.52, 0.34, 0.08], [-0.6, 0.86, 0.12]], 0.01, 0x3a3c3e, K.fix, 4); }); },
];
function personGeo(v, lod) { const m = new Body(lod); LOOKS[v](m); return m.finish(); }
function birdGeo() { // martin triste : corps brun, tête noire, bec et pattes jaunes
  const m = new Body(0); m.k = 7; m.loft([[0.07, -0.13, 0, 0.01, 0.012], [0.085, -0.06, 0, 0.05, 0.03], [0.1, 0.0, 0, 0.075, 0.04], [0.13, 0.04, 0, 0.045, 0.036], [0.15, 0.07, 0, 0.026, 0.024, 0.4], [0.18, 0.082, 0, 0.026, 0.023, 0.3], [0.195, 0.08, 0, 0.008, 0.008, 0.3]], 0x5f4c3c, K.fix); m.bx(0.1, 0.13, 0.163, 0.172, -0.005, 0.005, 0xe2a71e, K.fix); m.quad([-0.2, 0.07, 0.022, -0.1, 0.085, 0.02, -0.1, 0.085, -0.02, -0.2, 0.07, -0.022], [0, 1, 0], [0, 0, 1, 1], 0x2c2420, K.fix); for (const s of [1, -1]) { m.rod([[0.0, 0.08, s * 0.014], [0.005, 0.0, s * 0.016]], 0.004, 0xd9a62a, K.fix, 3); m.at(s > 0 ? PART.wingL : PART.wingR, () => { const q = [0.06, 0.105, s * 0.03, -0.07, 0.105, s * 0.03, -0.1, 0.105, s * 0.17, 0.02, 0.105, s * 0.19]; for (const o of [1, -1]) { const p = (o > 0) === (s > 0) ? q : [q[3], q[4], q[5], q[0], q[1], q[2], q[9], q[10], q[11], q[6], q[7], q[8]]; const t = o > 0 ? p : p; m.quad(t, [0, (o > 0) === (s > 0) ? 1 : -1, 0], [0, 0, 1, 1], 0x4a3a2e, K.fix, m.p); } }); } return m.finish();
}

const geom = (g) => { const b = new THREE.InstancedBufferGeometry(); const r = new Int8Array(g.mat.length); void r; b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 4, true)); b.setAttribute('tint', new THREE.BufferAttribute(g.col, 4, true)); b.setAttribute('mat', new THREE.BufferAttribute(g.mat, 4, true)); b.setIndex(new THREE.BufferAttribute(g.idx, 1)); b.instanceCount = 0; return b; };
class Crowd { // ia : x y z cap ; ip : x cap z phase précédents ; ic : couleur et graine ; ph : phase, posture, échelle, amplitude
  constructor(E, g, mat, cap, layers) { const b = geom(g); this.cap = cap; this.n = 0; this.at = {}; for (const k of ['ia', 'ip', 'ic', 'ph']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); b.setAttribute(k, a); this.at[k] = a; } b.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); const m = (this.mesh = new THREE.Mesh(b, mat)); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.layers.disableAll(); for (const l of layers) m.layers.enable(l); E.scene.add(m); }
  add(x, y, z, a, px, pz, pa, c, sd, ph, pph, pose, sc, amp) { if (this.n >= this.cap) return; const i = this.n++ * 4, { ia, ip, ic, ph: q } = this.at; const A = ia.array, B = ip.array, C = ic.array, D = q.array; A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = a; B[i] = px; B[i + 1] = pa; B[i + 2] = pz; B[i + 3] = pph; C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2]; C[i + 3] = sd; D[i] = ph; D[i + 1] = pose; D[i + 2] = sc; D[i + 3] = amp; }
  flush() { this.mesh.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0; if (this.n) for (const k in this.at) { const a = this.at[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; } }
}

const palette = wgslFn(`
fn personColor(k: f32, inst: vec4<f32>, tint: vec3<f32>, p: vec3<f32>) -> vec4<f32> {
  let id = i32(round(k)); let s = inst.w; let t = tint * tint; let a = fract(s * 7.31); let b = fract(s * 23.17); let c = fract(s * 51.7);
  if (id == 12) { var skin = vec3<f32>(0.56, 0.35, 0.235); if (a > 0.86) { skin = vec3<f32>(0.115, 0.06, 0.036); } else if (a > 0.7) { skin = vec3<f32>(0.21, 0.112, 0.066); } else if (a > 0.48) { skin = vec3<f32>(0.36, 0.205, 0.126); } else if (a > 0.24) { skin = vec3<f32>(0.47, 0.285, 0.185); } return vec4<f32>(skin * t, 0.55); }
  if (id == 13) { return vec4<f32>(mix(vec3<f32>(0.011, 0.009, 0.008), vec3<f32>(0.075, 0.036, 0.018), pow(b, 6.0)) * t, 0.42); }
  if (id == 11) { var low = vec3<f32>(0.022, 0.03, 0.055); if (b > 0.82) { low = vec3<f32>(0.33, 0.27, 0.19); } else if (b > 0.64) { low = vec3<f32>(0.018, 0.018, 0.02); } else if (b > 0.45) { low = vec3<f32>(0.06, 0.1, 0.18); } else if (b > 0.3) { low = vec3<f32>(0.14, 0.145, 0.15); } return vec4<f32>(low * t * (0.88 + 0.12 * sin(p.y * 70.0 + sin(p.z * 60.0))), 0.92); }
  if (id == 14) { var q = vec3<f32>(0.07, 0.28, 0.24); if (c > 0.85) { q = vec3<f32>(0.6, 0.2, 0.03); } else if (c > 0.68) { q = vec3<f32>(0.035, 0.06, 0.16); } else if (c > 0.52) { q = vec3<f32>(0.62, 0.42, 0.42); } else if (c > 0.36) { q = vec3<f32>(0.6, 0.55, 0.43); } else if (c > 0.2) { q = vec3<f32>(0.025, 0.026, 0.03); } return vec4<f32>(q * t, 0.85); }
  if (id == 10) { var q = inst.rgb; if (c < 0.17) { q = mix(q, vec3<f32>(0.72, 0.7, 0.66), step(0.5, fract(p.y * 17.0))); } else if (c < 0.27) { q *= 0.72 + 0.28 * step(0.5, fract(p.y * 13.0)) + 0.28 * step(0.5, fract(p.z * 13.0)); } else if (c < 0.36) { let g = fract(vec2<f32>(p.y * 15.0 + floor(p.z * 15.0) * 0.5, p.z * 15.0)) - 0.5; q = mix(q, vec3<f32>(0.75, 0.7, 0.6), step(length(g), 0.24)); } return vec4<f32>(q * t * (0.9 + 0.1 * sin(p.y * 46.0 + 3.0 * sin(p.z * 21.0))), 0.9); }
  return vec4<f32>(pow(tint, vec3<f32>(2.2)), select(0.8, 0.22, id == 15));
}`);
function crowdMaterial() {
  const m = new THREE.MeshStandardNodeMaterial(); const ia = attribute('ia', 'vec4'), ip = attribute('ip', 'vec4'), ic = attribute('ic', 'vec4'), ph = attribute('ph', 'vec4'); const mt = attribute('mat', 'vec4').mul(255), n0 = attribute('normal', 'vec3');
  const rot = (p, a) => vec3(a.cos().mul(p.x).add(a.sin().mul(p.z)), p.y, a.cos().mul(p.z).sub(a.sin().mul(p.x))); const pose = (v, w, t) => bodyPose(positionGeometry, v, float(w), mt.y, t, ph.y, ph.w, ic.w);
  m.positionNode = Fn(() => { positionPrevious.assign(rot(pose(positionGeometry, 1, ip.w).mul(ph.z), ip.y).add(vec3(ip.x, ia.y, ip.z))); return rot(pose(positionGeometry, 1, ph.x).mul(ph.z), ia.w).add(ia.xyz); })();
  const N = normalize(varying(Fn(() => rot(pose(n0, 0, ph.x), ia.w))())); const c = palette(varying(mt.x), varying(ic), varying(attribute('tint', 'vec4')).rgb, varying(positionGeometry)).toVar();
  m.colorNode = c.rgb; m.roughnessNode = c.a; m.metalnessNode = float(0); m.normalNode = normalize(cameraViewMatrix.mul(vec4(N, 0)).xyz); const G = giAt(N).toVar(); m.aoNode = G.a; m.emissiveNode = c.rgb.mul(lampAt(N).add(G.rgb)); void fract; void mix; return m;
}

const SHIRT = [[0.75, 0.74, 0.7], [0.75, 0.74, 0.7], [0.1, 0.17, 0.33], [0.45, 0.06, 0.05], [0.035, 0.036, 0.04], [0.035, 0.036, 0.04], [0.14, 0.3, 0.22], [0.66, 0.42, 0.08], [0.28, 0.44, 0.6], [0.56, 0.26, 0.3], [0.26, 0.26, 0.28], [0.58, 0.52, 0.4], [0.42, 0.62, 0.58], [0.68, 0.36, 0.2]];
const WALKERS = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 8, 9, 9];
/** affluence selon l'heure : repas (tables) et journée (le reste) */
const bump = (h, a, s) => Math.exp(-((((h - a + 36) % 24) - 12) ** 2) / (2 * s * s));
export const crowdAt = (h, food) => (food ? Math.min(1, 0.12 + 0.6 * bump(h, 8.5, 1.4) + 0.85 * bump(h, 12.6, 1.3) + 0.35 * bump(h, 16, 2) + 0.95 * bump(h, 19.8, 2)) : Math.min(1, 0.1 + 0.95 * bump(h, 14, 4.2) + 0.7 * bump(h, 20, 2)));

export class People {
  constructor(E, world, life) {
    this.E = E; this.world = world; this.life = life; const mat = crowdMaterial(); this.batches = LOOKS.map((_, v) => [new Crowd(E, personGeo(v, 0), mat, v > 9 ? 16 : 40, [1, 2, 3]), new Crowd(E, personGeo(v, 1), mat, v > 9 ? 40 : 160, [1, 3])]); this.bird = new Crowd(E, birdGeo(), mat, 60, [1, 2]); this.walkers = []; this.flocks = []; this.time = 0; this.o = [];
  }
  get all() { return [...this.batches.flat(), this.bird]; }
  put(v, d, ...a) { this.batches[v][d < 24 ? 0 : 1].add(...a); }

  spawn(pos, first) {
    const L = this.life.walkList, W0 = this.world, o = this.o; const g = L[Math.floor(Math.random() * L.length)]; if (g.dead) return; const s = Math.random() * g.len, road = g.c <= 5; const r = Math.random(); const wheel = (g.c === 9 || g.c === 5 || (g.c === 8 && g.w >= 2.4)) && r < (g.c === 9 ? 0.5 : 0.1); const jog = !wheel && !road && g.c >= 8 && r > 0.9 && g.w >= 1.6; const dir = Math.random() < 0.5 ? 1 : -1;
    const off = wheel ? (road ? dir * -(g.w / 2 - 0.7) : dir * -Math.min(0.9, g.w * 0.25)) : road ? (Math.random() < 0.5 ? 1 : -1) * (g.w / 2 + 1.3 + Math.random() * 1.2) : (Math.random() - 0.5) * Math.min(2.4, g.w * 0.6); this.life.at(g, s, off, o); const d = Math.hypot(o[0] - pos.x, o[1] - pos.z); if (d < (first ? 5 : 45) || d > 130) return; const k = W0.surfAt(o[0], o[1]); if (k === G.water || k === 255 || (k <= 1 && !wheel)) return;
    const n = wheel || jog ? 1 : Math.random() < 0.34 ? (Math.random() < 0.3 ? 3 : 2) : 1; let lead = null; const v = wheel ? 3.6 + Math.random() * 2 : jog ? 2.5 + Math.random() * 0.7 : 0.95 + Math.random() * 0.5;
    for (let i = 0; i < n; i++) { const kid = i === 2 && Math.random() < 0.6; const p = { g, s, off: off + (i ? (i === 1 ? 0.62 : -0.6) : 0), dir, v, x: o[0], z: o[1], a: 0, ph: Math.random() * 6, va: wheel ? (Math.random() < 0.5 ? 11 : 10) : jog ? (Math.random() < 0.5 ? 1 : 4) : WALKERS[Math.floor(Math.random() * WALKERS.length)], pose: wheel ? POSE.ride : jog ? POSE.jog : POSE.walk, col: SHIRT[Math.floor(Math.random() * SHIRT.length)], sd: Math.random(), amp: 1, idle: 0, still: Math.random() < 0.4 ? POSE.phone : POSE.walk, sc: kid ? 0.66 + Math.random() * 0.14 : 0.93 + Math.random() * 0.12, lead, wheel, new: true }; if (kid) p.va = Math.random() < 0.5 ? 1 : 4; if (lead) p.still = POSE.talk; this.walkers.push(p); lead ??= p; }
  }
  update(pos, dt, player, hour) {
    const L = this.life, W0 = this.world, o = this.o; this.time += dt; this.first = (this.first ?? 0) + 1; for (const b of this.all) b.n = 0; const busy = crowdAt(hour, false), want = Math.min(190, (L.walkList?.length ?? 0) * 1.7) * L.density * (0.25 + 0.75 * busy);
    if (L.walkList?.length) for (let i = 0; i < 5 && this.walkers.length < want; i++) this.spawn(pos, this.first < 90);
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const p = this.walkers[i], q = p.lead; if (p.gone) { this.walkers.splice(i, 1); continue; } const d = Math.hypot(p.x - pos.x, p.z - pos.z); if (p.g.dead || d > 150 || q?.gone) { p.gone = true; this.walkers.splice(i, 1); continue; }
      if (q) { p.g = q.g; p.s = q.s; p.dir = q.dir; p.idle = q.idle; } else {
        if (p.idle > 0) p.idle -= dt; else if (p.pose === POSE.walk && Math.random() < dt * 0.016) p.idle = 3 + Math.random() * 9; p.s += p.dir * (p.idle > 0 ? 0 : p.v) * dt;
        if (p.s < 0.3 || p.s > p.g.len - 0.3) { const node = p.s < 1 ? p.g.a : p.g.b; const nx = (L.nodes.get(node) ?? []).filter((e) => e !== p.g && !e.st && !e.h && (p.wheel ? e.c >= 5 && e.c <= 9 : e.c >= 7)); if (nx.length && (p.g.c >= 7 || p.wheel)) { const e = nx[Math.floor(Math.random() * nx.length)]; p.g = e; p.dir = e.a === node ? 1 : -1; p.s = p.dir > 0 ? 0.4 : e.len - 0.4; if (p.wheel) p.off = p.dir * -(e.c === 5 ? e.w / 2 - 0.7 : Math.min(0.9, e.w * 0.25)); else p.off = Math.max(-e.w * 0.35, Math.min(e.w * 0.35, p.off)); } else { p.dir *= -1; if (p.wheel) p.off *= -1; p.s = Math.max(0.4, Math.min(p.g.len - 0.4, p.s)); } } }
      L.at(p.g, p.s, p.off, o); const px = p.x, pz = p.z, pa = p.a, pph = p.ph; let tx = o[0], tz = o[1], near = 1e9; if (player) { const ex = tx - player.x, ez = tz - player.z, e = Math.hypot(ex, ez); near = e; const R = this.bell > 0 ? 2.6 : 1.4; if (e < R) { tx += (ex / (e || 1)) * (R - e); tz += (ez / (e || 1)) * (R - e); } }
      if (p.new) { p.new = false; p.x = tx; p.z = tz; p.a = Math.atan2(-o[3] * p.dir, o[2] * p.dir); } else { const k = 1 - Math.exp(-dt * (p.wheel ? 6 : 4)); p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; }
      const mx = p.x - px, mz = p.z - pz, m = Math.hypot(mx, mz), sp = dt > 0 ? Math.min(7, m / dt) : 0; let ta = p.a; if (sp > 0.25) ta = Math.atan2(-mz, mx); else if (q) ta = Math.atan2(-(q.z - p.z), q.x - p.x); else if (near < 6 && player && p.idle > 0) ta = Math.atan2(-(player.z - p.z), player.x - p.x); let da = ta - p.a; da = Math.atan2(Math.sin(da), Math.cos(da)); p.a += da * Math.min(1, dt * 6);
      p.amp += ((sp > 0.25 ? Math.min(1, 0.45 + sp * 0.45) : 0) - p.amp) * Math.min(1, dt * 6); const still = p.pose === POSE.walk && p.amp < 0.06 && p.still; p.ph += p.wheel ? sp * dt * 1.7 : p.pose === POSE.jog ? sp * dt * 3.1 : sp > 0.25 ? (sp * dt * 4.1) / p.sc : dt; const y = W0.surfAt(p.x, p.z) <= 1 ? 0 : 0.14; this.put(p.va, d, p.x, y, p.z, p.a, px, pz, pa, p.col, p.sd, p.ph, pph, still ? p.still : p.pose, p.sc, p.amp);
    }
    if (this.bell > 0) this.bell -= dt; this.spots(pos, dt, hour); this.birds(pos, dt, player); for (const b of this.all) b.flush();
  }
  /** gens immobiles posés par les générateurs : tables, comptoirs, arrêts, bancs. [x, y, z, cap, posture, tenue, graine, genre] */
  spots(pos, dt, hour) {
    const food = crowdAt(hour, true) * this.life.density, day = crowdAt(hour, false) * this.life.density, t = this.time;
    for (const c of this.world.cells.values()) { if (!c.loaded) continue; const gx = (c.cx + 0.5) * CELL, gz = -(c.cy + 0.5) * CELL; if (Math.abs(gx - pos.x) > 240 || Math.abs(gz - pos.z) > 240) continue;
      for (let k = -1; k < 4; k++) { const S = k < 0 ? c.spots : c.detail[k]?.spots; if (!S) continue; for (let i = 0; i < S.length; i += 8) { const x = gx + S[i], z = gz + S[i + 2], dx = x - pos.x, dz = z - pos.z, d2 = dx * dx + dz * dz; if (d2 > 9800) continue; const sd = S[i + 6], tk = S[i + 7], kind = tk % 16, tg = (tk - kind) / 16; if (tg && shutAt(Math.floor((tg - TAG) / 8), (tg - TAG) % 8, hour) > 0.4) continue; if (fract1(sd * 97.3) > (kind === 1 ? food : kind === 2 ? Math.min(1, food + 0.35) : day)) continue; const pose = S[i + 4], a = S[i + 3], ph = t + sd * 50; const va = S[i + 5] >= 0 ? S[i + 5] : WALKERS[Math.floor(fract1(sd * 31.7) * WALKERS.length)]; this.put(va === 6 && pose !== POSE.look ? 2 : va, Math.sqrt(d2), x, S[i + 1], z, a, x, z, a, SHIRT[Math.floor(fract1(sd * 13.9) * SHIRT.length)], sd, ph, ph - dt, pose, 0.93 + fract1(sd * 5.7) * 0.12, 0); } } }
  }
  /** petites bandes d'oiseaux au sol, qui s'envolent quand on approche */
  birds(pos, dt, player) {
    const W0 = this.world, o = this.o, L = this.life.walkList; if (this.flocks.length < 4 && L?.length && this.E.night < 0.4 && Math.random() < 0.05) { const g = L[Math.floor(Math.random() * L.length)]; if (!g.dead && g.c >= 7) { this.life.at(g, Math.random() * g.len, (Math.random() - 0.5) * g.w, o); const d = Math.hypot(o[0] - pos.x, o[1] - pos.z); const k = W0.surfAt(o[0], o[1]); if (d > 28 && d < 90 && k > 1 && k !== G.water && k !== 255) this.flocks.push({ x: o[0], z: o[1], fly: 0, b: Array.from({ length: 3 + Math.floor(Math.random() * 6) }, () => ({ x: (Math.random() - 0.5) * 3, y: 0, z: (Math.random() - 0.5) * 3, a: Math.random() * 6.28, sd: Math.random(), v: 0 })) }); } }
    for (let i = this.flocks.length - 1; i >= 0; i--) { const f = this.flocks[i]; const d = Math.hypot(f.x - pos.x, f.z - pos.z); if (d > 120 || f.fly > 7) { this.flocks.splice(i, 1); continue; } if (!f.fly && player && Math.hypot(f.x - player.x, f.z - player.z) < 7) { f.fly = 0.001; f.dir = Math.atan2(-(f.z - player.z), f.x - player.x); } if (f.fly) f.fly += dt;
      for (const b of f.b) { const px = f.x + b.x, pz = f.z + b.z, pa = b.a; if (f.fly > b.sd * 0.4) { const a = f.dir + (b.sd - 0.5) * 1.1; let da = a - b.a; da = Math.atan2(Math.sin(da), Math.cos(da)); b.a += da * Math.min(1, dt * 9); b.v = Math.min(9, b.v + dt * 9); b.x += Math.cos(b.a) * b.v * dt; b.z -= Math.sin(b.a) * b.v * dt; b.y += (2.6 + b.sd * 1.6) * dt; } else if (Math.random() < dt * 0.5) b.a += (Math.random() - 0.5) * 2.5; const fl = b.y > 0.01, w = fl ? this.time * 34 + b.sd * 9 : this.time + b.sd * 9; const x = f.x + b.x, z = f.z + b.z, y = (W0.surfAt(f.x, f.z) <= 1 ? 0 : 0.14) + b.y; this.bird.add(x, y, z, b.a, px, pz, pa, [0, 0, 0], b.sd, w, w - dt * (fl ? 34 : 1), fl ? POSE.fly : POSE.peck, 1.15, 0); } }
  }
}
const fract1 = (x) => x - Math.floor(x);
