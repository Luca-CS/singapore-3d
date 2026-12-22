// Shaders WGSL : surface unique du monde statique, ciel, éclairage des lampadaires.
import { wgsl, wgslFn } from 'three/tsl';
import { M, STYLES } from './mats.js';

const f = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
export const SIZES = [5, 6, 2.4, 3, 3.6, 4, 4, 3, 3, 4, 2.4, 4, 1.2, 2, 1, 5, 1.6, 1.92];

export const common = wgsl(`
fn h11(p: f32) -> f32 { var x = fract(p * 0.1031); x *= x + 33.33; x *= x + x; return fract(x); }
fn h21(p: vec2<f32>) -> f32 { var q = fract(vec3<f32>(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn vn(p: vec2<f32>) -> f32 { let i = floor(p); let u = fract(p); let w = u * u * (3.0 - 2.0 * u); return mix(mix(h21(i), h21(i + vec2<f32>(1.0, 0.0)), w.x), mix(h21(i + vec2<f32>(0.0, 1.0)), h21(i + vec2<f32>(1.0, 1.0)), w.x), w.y); }
fn lin(c: vec3<f32>) -> vec3<f32> { return pow(c, vec3<f32>(2.2)); }
// bande filtrée : 1 entre lo et hi, avec un bord de la largeur d'un pixel
fn band(x: f32, lo: f32, hi: f32, w: f32) -> f32 { let k = max(w, 1e-4); return clamp((x - lo) / k + 0.5, 0.0, 1.0) * clamp((hi - x) / k + 0.5, 0.0, 1.0); }
fn rect(p: vec2<f32>, lo: vec2<f32>, hi: vec2<f32>, w: vec2<f32>) -> f32 { return band(p.x, lo.x, hi.x, w.x) * band(p.y, lo.y, hi.y, w.y); }
// pièce fictive derrière une vitre : couleur vue dans la direction d (repère du mur, z vers l'intérieur)
fn room(p: vec2<f32>, d: vec3<f32>, seed: f32, size: vec3<f32>, shop: f32) -> vec3<f32> {
  let cell = floor(p / size.xy); let q = fract(p / size.xy) * size.xy; let s = h11(seed * 1.7 + cell.x * 3.1 + cell.y * 7.7);
  let tx = select((0.0 - q.x) / min(d.x, -1e-4), (size.x - q.x) / max(d.x, 1e-4), d.x > 0.0); let ty = select((0.0 - q.y) / min(d.y, -1e-4), (size.y - q.y) / max(d.y, 1e-4), d.y > 0.0); let tz = size.z / max(d.z, 1e-3);
  let t = min(tz, min(tx, ty)); let h = vec3<f32>(q, 0.0) + d * t; let pal = h11(s * 71.0); var wall = mix(vec3<f32>(0.66, 0.6, 0.52), vec3<f32>(0.5, 0.57, 0.6), s); if (shop > 0.5) { wall = mix(wall, vec3<f32>(0.35 + 0.5 * h11(pal * 3.1), 0.3 + 0.4 * h11(pal * 7.3), 0.25 + 0.4 * h11(pal * 11.9)), 0.55); } var c = wall; var dep = h.z;
  if (t == ty) {
    if (d.y < 0.0) { let f = fract(h.xz / 0.6); let ln = step(0.04, f.x) * step(0.04, f.y); c = mix(vec3<f32>(0.36, 0.28, 0.2), vec3<f32>(0.55, 0.53, 0.5), step(0.5, pal)) * (0.75 + 0.25 * ln); }
    else { c = vec3<f32>(0.62); let f = abs(fract(h.xz / vec2<f32>(1.6, 1.3)) - 0.5); if (f.x < 0.3 && f.y < 0.07) { c = vec3<f32>(2.6, 2.5, 2.3); } }
  } else if (t == tz || shop > 0.5) {
    let g = select(vec2<f32>(h.z, h.y), h.xy, t == tz); c = wall * 0.9;
    if (shop > 0.5) { let sh = floor(g.y / 0.42); let w = 0.09 + 0.14 * h11(s * 13.0 + sh); let it = h21(vec2<f32>(floor(g.x / w), sh + s * 50.0)); let fy = fract(g.y / 0.42); if (g.y < 2.3) { c = select(vec3<f32>(0.05), mix(vec3<f32>(0.2, 0.17, 0.15), vec3<f32>(0.25 + 0.75 * it, 0.2 + 0.6 * h11(it * 37.0), 0.15 + 0.6 * h11(it * 91.0)), step(fy, 0.45 + 0.4 * h11(it * 17.0))), fy < 0.88); if (fy >= 0.88) { c = vec3<f32>(0.55, 0.48, 0.4); } } else if (g.y > 2.45 && g.y < 2.85 && t == tz) { c = vec3<f32>(1.1, 0.9, 0.6) * (0.5 + 0.8 * h21(vec2<f32>(floor(g.x / 0.8), s))); } }
    else { if (g.y < 0.95 && h21(vec2<f32>(floor(g.x / 1.1), s * 90.0)) > 0.4) { c = mix(vec3<f32>(0.3, 0.2, 0.13), vec3<f32>(0.25, 0.32, 0.38), h11(s * 31.0)); } if (g.y > 1.4 && g.y < 2.0 && fract(g.x / 1.7 + s) < 0.35) { c = vec3<f32>(0.45, 0.35, 0.25); } }
  }
  if (shop > 0.5) { // comptoirs, portants et silhouettes à mi-profondeur
    for (var k = 0; k < 2; k++) { let z = size.z * (0.24 + 0.3 * f32(k)); let tm = z / max(d.z, 1e-3); if (tm >= t) { continue; } let g = q + d.xy * tm; if (g.x < 0.1 || g.x > size.x - 0.1) { continue; } let i = floor(g.x / 0.85 + f32(k) * 0.4); let r = h21(vec2<f32>(i + cell.x * 7.0, s * 30.0 + f32(k))); let fx = fract(g.x / 0.85 + f32(k) * 0.4) - 0.5; var hit = false; var o = vec3<f32>(0.0);
      if (r < 0.4) { hit = g.y < 0.92; o = select(mix(vec3<f32>(0.42, 0.28, 0.17), vec3<f32>(0.75, 0.74, 0.7), step(0.2, r)), vec3<f32>(0.85), g.y > 0.86); }
      else if (r < 0.62) { hit = g.y > 0.45 && g.y < 1.45 && abs(fx) < 0.42; let j = h11(floor(g.x / 0.06) * 0.37 + r); o = vec3<f32>(0.25 + 0.7 * j, 0.2 + 0.6 * h11(j * 31.0), 0.25 + 0.6 * h11(j * 57.0)) * 0.8; }
      else if (r < 0.76) { let y = g.y; let head = length(vec2<f32>(fx * 0.85, y - 1.62)) < 0.105; let bd = y < 1.5 && abs(fx * 0.85) < mix(0.1, 0.22, smoothstep(0.0, 1.3, y)); hit = head || bd; o = select(vec3<f32>(0.2 + 0.7 * h11(r * 99.0), 0.2 + 0.5 * h11(r * 57.0), 0.25 + 0.5 * h11(r * 23.0)), vec3<f32>(0.5, 0.33, 0.24), head); if (y < 0.8 && !head) { o = vec3<f32>(0.1, 0.11, 0.16); } }
      if (hit) { c = o; dep = z; break; } } }
  return c * (1.0 - 0.5 * dep / size.z);
}
const STY = array<vec4<f32>, ${STYLES.length}>(${STYLES.map((s) => `vec4<f32>(${f(s.bay)}, ${f(s.fh)}, ${f(s.w)}, ${f(s.h)})`).join(', ')});
const STZ = array<vec4<f32>, ${STYLES.length}>(${STYLES.map((s) => `vec4<f32>(${f(s.sill)}, ${f(s.d)}, ${f(s.t)}, 0.0)`).join(', ')});
const TSZ = array<f32, ${SIZES.length}>(${SIZES.map(f).join(', ')});
const SHUT = array<vec3<f32>, 6>(vec3<f32>(0.05, 0.15, 0.11), vec3<f32>(0.03, 0.08, 0.14), vec3<f32>(0.19, 0.044, 0.026), vec3<f32>(0.105, 0.21, 0.24), vec3<f32>(0.25, 0.144, 0.043), vec3<f32>(0.79, 0.75, 0.62));
`);

/**
 * Surface du monde. Sortie : colonnes = [albédo, rugosité], [normale monde, métal], [émission, occlusion], [ , , , opacité].
 */
export const surface = wgslFn(`
fn worldSurface(tA: texture_2d_array<f32>, sA: sampler, tN: texture_2d_array<f32>, sN: sampler, wp: vec3<f32>, n0: vec3<f32>, uv: vec2<f32>, tint: vec4<f32>, mt: vec4<f32>, eye: vec3<f32>, night: f32, time: f32, wet: f32) -> mat4x4<f32> {
  let id = i32(round(mt.x)); let sty = i32(round(mt.y)); let seed = round(mt.z); let flag = i32(round(mt.w));
  let N = normalize(n0); let V = normalize(eye - wp); let dist = distance(eye, wp);
  var T = vec3<f32>(1.0, 0.0, 0.0); if (abs(N.y) < 0.98) { T = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), N)); } let B = cross(N, T);
  let dx = dpdx(uv); let dy = dpdy(uv); let fw = abs(dx) + abs(dy);
  let base = lin(tint.rgb); var alb = base; var rough = 0.8; var metal = 0.0; var nor = N; var em = vec3<f32>(0.0); var ao = 1.0;
  let Vt = vec3<f32>(dot(V, T), dot(V, B), max(dot(V, N), 0.08));
  if (id < 18) {
    let k = 1.0 / TSZ[id]; let p = uv * k; let a = textureSampleGrad(tA, sA, p, id, dx * k, dy * k); let n = textureSampleGrad(tN, sN, p, id, dx * k, dy * k);
    let av = textureSampleLevel(tA, sA, p, id, 9.0).rgb; let ff = smoothstep(18.0, 140.0, dist) * select(0.9, 0.55, flag == 2); alb = mix(a.rgb, av, ff) * base; rough = a.a; var nx = n.xy * 2.0 - 1.0; ao = n.a;
    if (flag == 2) { // sols : une deuxième échelle casse la répétition, une troisième salit
      let q = vec2<f32>(p.y * 0.31 - p.x * 0.17, p.x * 0.31 + p.y * 0.17); let a2 = textureSampleGrad(tA, sA, q, id, dx * k * 0.35, dy * k * 0.35).rgb; let g = vn(wp.xz * 0.11) * 0.65 + vn(wp.xz * 0.47) * 0.35;
      if (id == 0 || id == 1 || id == 5 || id == 6 || id == 7) { alb = mix(alb, mix(a2, av, ff) * base, 0.45); }
      alb *= 0.84 + 0.3 * g; if (id == 0) { alb *= 0.92 + 0.16 * vn(wp.xz * 0.03); rough -= 0.1 * g; }
      let pud = smoothstep(0.3, 0.5, vn(wp.xz * 0.21) * 0.7 + vn(wp.xz * 0.9) * 0.3 - n.b * 0.25) * wet; alb *= 1.0 - 0.42 * wet; rough = mix(mix(rough, 0.3, wet), 0.04, pud); nx *= 1.0 - 0.95 * pud;
    }
    nor = normalize(N + (T * nx.x + B * nx.y) * select(1.0, 0.7, id == 9));
  } else if (id == ${M.facade}) {
    let s = STY[sty]; let z = STZ[sty]; let cell = floor(uv); let q = uv - cell; let r = h21(cell + vec2<f32>(seed * 1.31, seed * 0.77)); let k = 1.0 / TSZ[9]; let m = uv * s.xy;
    let a = textureSampleGrad(tA, sA, m * k, 9, dx * s.xy * k, dy * s.xy * k); let wallc = mix(a.rgb, textureSampleLevel(tA, sA, m * k, 9, 9.0).rgb, smoothstep(18.0, 140.0, dist) * 0.9) * base; let far = smoothstep(0.35, 1.1, max(fw.x, fw.y));
    let lo = vec2<f32>(0.5 - s.z * 0.5, z.x); let hi = vec2<f32>(0.5 + s.z * 0.5, min(0.97, z.x + s.w)); let sh = -Vt.xy / Vt.z * z.y / s.xy; let w = rect(q, lo, hi, fw); let w2 = rect(q + sh, lo, hi, fw); let pane = w * w2;
    var glass = vec3<f32>(0.035, 0.045, 0.05); var gr = 0.08; var gm = 0.35; let lit = select(0.0, 1.0, h11(r * 57.0 + seed) < 0.34) * night;
    let cur = h11(r * 91.0); if (cur < 0.42 && z.z != 3.0) { glass = mix(vec3<f32>(0.42, 0.39, 0.34), vec3<f32>(0.2, 0.24, 0.27), h11(r * 13.0)) * (0.55 + 0.25 * sin(q.x * 90.0) * (1.0 - min(1.0, fw.x * 30.0))); gr = 0.5; gm = 0.0; }
    if (z.z == 4.0) { let c = SHUT[i32(h11(seed * 3.3) * 5.99)]; if (r < 0.72) { let y = fract(q.y * 42.0); glass = c * (0.6 + 0.5 * mix(y, 0.5, clamp(fw.y * 42.0, 0.0, 1.0))); gr = 0.6; gm = 0.0; } }
    if (z.z == 1.0) { glass = wallc * 0.34; gr = 0.9; gm = 0.0; if (fract(q.x + 0.1) < 0.3) { glass *= 0.5; } }
    if (z.z == 3.0) { glass = vec3<f32>(0.035, 0.034, 0.032); gr = 0.9; gm = 0.0; }
    if (z.z == 5.0 && fract(cell.x * 0.5) < 0.4) { let r2 = band(q.y, 0.0, 0.34, fw.y); glass = mix(glass, vec3<f32>(0.2, 0.27, 0.28), r2 * 0.7); }
    var c = mix(wallc, wallc * 0.55, w * (1.0 - w2)); c = mix(c, glass, pane); let cov = s.z * s.w; let mean = mix(wallc, glass, cov * 0.92);
    c *= 1.0 - 0.16 * band(q.y, 0.0, 0.05, fw.y) * (1.0 - far); alb = mix(c, mean, far); let g = mix(pane, cov, far); rough = mix(a.a, gr, g); metal = gm * g; let warm = mix(vec3<f32>(1.0, 0.66, 0.34), vec3<f32>(0.85, 0.92, 1.0), step(0.68, h11(r * 23.0))); em = warm * lit * mix(pane, cov, far) * 1.6;
    let jit = (vec2<f32>(h11(r * 7.0), h11(r * 11.0)) - 0.5) * 0.03 * g * (1.0 - far); nor = normalize(N + T * jit.x + B * jit.y); ao = 1.0 - 0.25 * w * (1.0 - far);
  } else if (id == ${M.curtain}) {
    let cell = floor(uv); let q = uv - cell; let r = h21(cell + vec2<f32>(seed * 1.31, seed * 0.77)); let far = smoothstep(0.3, 1.0, max(fw.x, fw.y)); let v3 = fract(seed * 0.173);
    let mul = max(1.0 - band(q.x, 0.035, 0.965, fw.x), (1.0 - band(q.y, 0.02, 0.98, fw.y))); let spH = 0.16 + 0.16 * v3; let sp = band(q.y, 0.0, spH, fw.y); let g0 = base * (0.62 + 0.3 * h11(cell.y * 0.37 + seed));
    var g = mix(g0 * mix(0.9, 1.12, r), g0 * 0.55, mix(sp, spH, far)); g = mix(g, vec3<f32>(0.42, 0.44, 0.45) * mix(0.5, 1.2, v3), mix(mul, 0.09, far)); alb = g; metal = mix(0.82, 0.4, mix(mul, 0.09, far)); rough = 0.09 + 0.1 * v3 + 0.12 * far;
    let jit = (vec2<f32>(r, h11(r * 17.0)) - 0.5) * 0.018; nor = normalize(N + (T * jit.x + B * jit.y) * (1.0 - far));
    let room3 = h21(vec2<f32>(floor(cell.x / 3.0), cell.y) + seed); let lit = select(0.0, 1.0, room3 < 0.4) * night * (1.0 - mix(sp, spH, far)) * (1.0 - mix(mul, 0.09, far)); em = mix(vec3<f32>(1.0, 0.72, 0.42), vec3<f32>(0.85, 0.92, 1.0), step(0.55, fract(room3 * 7.0))) * lit * (0.25 + 0.6 * r * r);
  } else if (id == ${M.glass}) {
    let r = h11(seed * 1.93 + 0.7); let d = vec3<f32>(-Vt.x, -Vt.y, Vt.z); let shop = select(0.0, 1.0, sty == 2); var c = room(uv + vec2<f32>(r * 3.0, 0.0), d, seed, vec3<f32>(3.6 + r, 2.9, 3.5 + shop * 2.5), shop) * 0.2; metal = 0.3; rough = 0.05;
    let lit = select(select(0.0, 1.0, h11(seed * 5.7) < 0.45), 1.0, sty == 2 && r < 0.86); if (sty == 0 && r < 0.45) { let open = 0.25 + 0.5 * h11(seed * 3.1); if (fract(uv.x * 0.9) < open || r < 0.2) { c = mix(vec3<f32>(0.5, 0.46, 0.38), vec3<f32>(0.22, 0.27, 0.32), h11(seed * 2.2)) * (0.42 + 0.14 * sin(uv.x * 70.0)); metal = 0.0; rough = 0.35; } }
    alb = c; let warm = mix(vec3<f32>(1.0, 0.68, 0.38), vec3<f32>(0.88, 0.94, 1.0), step(0.6, h11(seed * 8.1))); em = c * warm * lit * (night * 3.6 + shop * 2.6); let jit = (vec2<f32>(h11(seed * 7.0), h11(seed * 11.0)) - 0.5) * 0.02; nor = normalize(N + T * jit.x + B * jit.y);
  } else if (id == ${M.shopfront}) {
    if (sty == 1) { let u = fract(uv.x / 6.2) * 6.2; let col = max(band(u, 0.0, 0.42, fw.x), band(u, 5.9, 6.2, fw.x)); let beam = smoothstep(3.3, 3.4, uv.y); let c = room(vec2<f32>(uv.x, uv.y), vec3<f32>(-Vt.x, -Vt.y, Vt.z), floor(uv.x / 6.2) + seed, vec3<f32>(6.2, 3.6, 2.3), 1.0); alb = mix(c * 0.42 + base * 0.06, base * 0.9, max(col, beam)); em = c * vec3<f32>(1.0, 0.75, 0.45) * night * 1.1 * (1.0 - max(col, beam)); rough = 0.8; }
    else if (sty == 4) { let u = fract(uv.x / 6.6) * 6.6; let col = band(u, 0.0, 0.5, fw.x); alb = mix(base * 0.2, base * 0.85, col); em = vec3<f32>(0.8, 0.95, 1.0) * 0.16 * night * (1.0 - col); rough = 0.9; }
    else { let bw = select(5.2, 3.2, sty == 3); let i = floor(uv.x / bw); let u = fract(uv.x / bw) * bw; let r = h21(vec2<f32>(i, seed)); let fr = max(1.0 - band(u, 0.1, bw - 0.1, fw.x), band(fract(uv.x / 1.6), 0.0, 0.04, fw.x / 1.6)); let c = room(uv, vec3<f32>(-Vt.x, -Vt.y, Vt.z), seed + i, vec3<f32>(bw, 4.4, 5.0), select(1.0, 0.0, sty == 3)); alb = mix(c * 0.24, vec3<f32>(0.2), fr); rough = 0.1; metal = 0.3 * (1.0 - fr); em = c * mix(vec3<f32>(1.0, 0.8, 0.55), vec3<f32>(0.9, 0.95, 1.0), r) * (1.0 - fr) * (night * 1.7 + 0.28);
      if (sty == 0 && uv.y > 3.3 && uv.y < 4.1) { let sc = vec3<f32>(h11(r * 9.0 + 0.1), h11(r * 19.0), h11(r * 29.0)); alb = mix(vec3<f32>(0.4), sc, 0.55) * 0.6; em = alb * night * 0.8; rough = 0.5; metal = 0.0; } }
  } else if (id == ${M.marking}) {
    let k = 1.0 / TSZ[0]; let a = textureSampleGrad(tA, sA, uv * k, 0, dx * k, dy * k); let wear = smoothstep(0.3, 0.75, vn(wp.xz * 1.7) * 0.6 + vn(wp.xz * 9.0) * 0.4); alb = mix(base * (0.72 + 0.4 * a.r), a.rgb, wear * 0.42); rough = 0.62; alb *= 1.0 - 0.35 * wet; rough = mix(rough, 0.3, wet);
  } else if (id == ${M.louvre}) {
    let per = select(select(0.055, 0.04, sty == 0), 0.09, sty == 2); let y = uv.y / per; let fy = clamp(fw.y / per, 0.0, 1.0); let t = fract(y); alb = base * mix(mix(0.42, 1.08, t), 0.75, fy); nor = normalize(N + B * mix(0.55, 0.12, t) * (1.0 - fy)); rough = select(0.62, 0.4, sty == 2);
  } else if (id == ${M.light}) {
    var on = 1.0; if (sty >= 2) { let ph = fract(time / 46.0 + seed / 255.0 + select(0.0, 0.5, flag > 60)); let g = ph < 0.4; let y = ph >= 0.4 && ph < 0.46; if (sty == 2) { on = f32(g); } else if (sty == 3) { on = f32(y); } else if (sty == 4) { on = f32(!g && !y); } else if (sty == 5) { on = f32(ph > 0.5 && ph < 0.9); } else { on = f32(!(ph > 0.5 && ph < 0.9)); } let c = length(uv - 0.5); let disc = 1.0 - smoothstep(0.44, 0.5, c); alb = base * 0.08; em = base * on * disc * 5.0; rough = 0.3; }
    else if (sty == 1) { alb = base * 0.7; em = base * vec3<f32>(1.0, 0.8, 0.55) * night * 2.2; } else { alb = base * 0.8; em = base * night * 14.0; rough = 0.4; }
  } else if (id == ${M.screen}) {
    let p = uv * select(0.35, 0.9, sty == 1); let t = floor(time / 6.0) + seed; let a = vn(p * 2.0 + t * 7.0); let b = vn(p * 3.1 - t * 3.0 + time * 0.06); let c0 = 0.5 + 0.5 * cos(6.283 * (vec3<f32>(0.0, 0.33, 0.67) + h11(t) + a * 0.5)); let bar = step(0.55, fract(p.y * 1.3 + h11(t * 3.0))); let c = mix(c0, vec3<f32>(0.95), bar * step(0.4, b) * 0.8); alb = c * 0.12; em = c * mix(0.9, 1.8, night) * select(1.0, 0.7, sty == 1); rough = 0.25;
  } else if (id == ${M.gloss}) { rough = select(0.25, f32(sty) / 255.0, sty > 0); metal = 0.0; if (flag == 2) { nor = normalize(vec3<f32>((vn(wp.xz * 1.5 + time * 0.5) - 0.5) * 0.16, 1.0, (vn(wp.zx * 1.7 - time * 0.4) - 0.5) * 0.16)); rough = 0.03; } }
  else if (id == ${M.steel}) { if (sty == 1) { alb = base * 0.5; rough = 0.08; metal = 0.55; } else { rough = 0.42; metal = 0.55; } }
  else if (id == ${M.dark}) { alb = base * 0.14 * (0.6 + 0.4 * uv.y / 3.0); rough = 1.0; em = vec3<f32>(0.75, 0.9, 1.0) * night * 0.07; }
  else { rough = select(0.7, f32(sty) / 255.0, sty > 0); }
  // Salissures : pied de mur humide et coulures, seulement sur les murs
  if (abs(N.y) < 0.3 && id != ${M.curtain} && id != ${M.light} && id != ${M.screen}) { let g = vn(vec2<f32>(dot(wp, T), wp.y) * vec2<f32>(1.6, 0.5)); alb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.9 + g, wp.y)) * step(0.0, wp.y); }
  // Relief filtré au loin, pour ne pas scintiller
  nor = normalize(mix(nor, N, smoothstep(60.0, 260.0, dist))); if (id < 18) { rough = mix(rough, max(rough, 0.75), smoothstep(40.0, 200.0, dist) * (1.0 - wet)); }
  return mat4x4<f32>(vec4<f32>(max(alb, vec3<f32>(0.0)), clamp(rough, 0.03, 1.0)), vec4<f32>(nor, metal), vec4<f32>(em, ao), vec4<f32>(1.0));
}`, [common]);

/** Lumière des lampadaires : grille de 16 m autour du joueur, deux lampes par case. Renvoie l'éclairement (couleur). */
export const lampLight = wgslFn(`
fn lampLight(g: texture_2d<f32>, wp: vec3<f32>, n: vec3<f32>, org: vec2<f32>, night: f32) -> vec3<f32> {
  if (night < 0.02) { return vec3<f32>(0.0); }
  let p = (wp.xz - org) / 16.0; let b = vec2<i32>(floor(p - 0.5)); var e = vec3<f32>(0.0);
  for (var i = 0; i < 4; i++) { let c = b + vec2<i32>(i & 1, i >> 1); if (c.x < 0 || c.y < 0 || c.x > 127 || c.y > 127) { continue; }
    for (var j = 0; j < 2; j++) { let l = textureLoad(g, vec2<i32>(c.x * 2 + j, c.y), 0); if (l.w < 0.5) { continue; } let d = l.xyz - wp; let d2 = dot(d, d); if (d2 > 700.0) { continue; } let L = d / sqrt(d2 + 0.01); let down = smoothstep(0.15, 0.75, L.y); let att = pow(clamp(1.0 - d2 / 700.0, 0.0, 1.0), 2.0) / (d2 + 6.0); let c3 = select(vec3<f32>(1.0, 0.87, 0.7) * 95.0, vec3<f32>(1.0, 0.7, 0.4) * 46.0, l.w < 1.5); e += c3 * att * down * max(dot(n, L) * 0.85 + 0.15, 0.0); } }
  let rad = dot(e, vec3<f32>(0.33)); e = e / (1.0 + rad * 0.16); e += vec3<f32>(1.0, 0.76, 0.54) * 0.085 * (0.62 + 0.38 * n.y) * exp(-max(wp.y, 0.0) / 70.0); // lueur de la ville
  return e * night;
}`);

export const skyFn = wgslFn(`
fn skyColor(dir: vec3<f32>, sun: vec3<f32>, zen: vec3<f32>, hor: vec3<f32>, glow: vec3<f32>, disc: f32) -> vec3<f32> {
  let y = max(dir.y, 0.0); let t = pow(1.0 - y, 3.2); var c = mix(zen, hor, t); let m = max(dot(dir, sun), 0.0);
  c += glow * (pow(m, 5.0) * 0.16 * (0.35 + t) + pow(m, 60.0) * 0.35 + pow(m, 900.0) * 1.2); c += glow * disc * smoothstep(0.99994, 0.999975, m) * 60.0;
  return c;
}`);

export const cloudFn = wgslFn(`
fn cloudLayer(tx: texture_2d<f32>, sm: sampler, dir: vec3<f32>, sun: vec3<f32>, base: vec3<f32>, lit: vec3<f32>, shade: vec3<f32>, time: f32, cover: f32) -> vec3<f32> {
  if (dir.y < 0.015) { return base; }
  let p = dir.xz / (dir.y + 0.09); let w = vec2<f32>(time * 0.0011, time * 0.0004); let q = p * 0.055 + w;
  let n = textureSampleLevel(tx, sm, q, 0.0); let n2 = textureSampleLevel(tx, sm, q * 3.7 + w * 1.7, 0.0); let n3 = textureSampleLevel(tx, sm, q * 13.0, 0.0);
  let d = n.r * 0.62 + n2.g * 0.27 + n3.b * 0.11; let e = 1.0 - cover; let a = smoothstep(e, e + 0.13, d);
  let s = sun.xz / max(sun.y + 0.35, 0.3) * 0.0055; let dn = textureSampleLevel(tx, sm, q + s, 0.0).r * 0.62 + textureSampleLevel(tx, sm, (q + s) * 3.7 + w * 1.7, 0.0).g * 0.27 + n3.b * 0.11;
  let l = clamp(1.0 - (dn - e) * 3.6, 0.0, 1.0) * 0.75 + 0.25 * (1.0 - smoothstep(e, e + 0.3, d)); let rim = pow(max(dot(dir, sun), 0.0), 8.0) * (1.0 - a) * 0.8; var c = mix(shade, lit, l) * (1.0 + rim);
  let ci = smoothstep(0.52, 0.9, textureSampleLevel(tx, sm, p * vec2<f32>(0.02, 0.05) + w * 0.6 + 0.37, 0.0).g) * 0.22; var o = mix(base, lit, ci);
  let hz = smoothstep(0.015, 0.16, dir.y); return mix(o, c, a * hz);
}`);
