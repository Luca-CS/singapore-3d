// Shaders WGSL : surface unique du monde statique, ciel, éclairage des lampadaires.
import { wgsl, wgslFn } from 'three/tsl';
import { M, STYLES, SHUTTERS } from './mats.js';
import { SHUT_WGSL } from './hours.js';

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
// série de produits sur une étagère de pas st
fn wares(g: vec2<f32>, s: f32, st: f32) -> vec3<f32> {
  let row = floor(g.y / st); let fy = fract(g.y / st); if (fy > 0.9) { return select(vec3<f32>(0.5, 0.47, 0.41), vec3<f32>(0.75, 0.62, 0.2), fract(g.x / 0.31 + row * 0.37) < 0.28); }
  let run = floor(g.x / 0.38 + h11(row * 3.1 + s * 9.0) * 5.0); let r = h21(vec2<f32>(run + s * 31.0, row + s * 7.0)); let w = 0.055 + 0.07 * h11(r * 13.0); let x = fract(g.x / w); let ht = 0.5 + 0.34 * h11(r * 91.0); if (fy > ht) { return vec3<f32>(0.055, 0.05, 0.045); }
  let c0 = 0.5 + 0.5 * cos(6.283 * (r * 2.7 + vec3<f32>(0.0, 0.3, 0.62))); let l = dot(c0, vec3<f32>(0.3, 0.59, 0.11)); var c = mix(vec3<f32>(l), c0, 0.46) * (0.35 + 0.45 * h11(r * 57.0)); let ty = fy / ht; if (ty > 0.3 && ty < 0.62) { c = mix(c, vec3<f32>(0.8, 0.77, 0.7), 0.65); } return c * select(1.0, 0.45, x < 0.1) * (0.72 + 0.28 * (1.0 - abs(x - 0.5) * 2.0));
}
fn cloth(r: f32) -> vec3<f32> { let k = h11(r * 71.0); if (k < 0.22) { return vec3<f32>(0.68, 0.66, 0.61); } if (k < 0.4) { return vec3<f32>(0.05, 0.052, 0.06); } if (k < 0.55) { return vec3<f32>(0.09, 0.14, 0.27); } if (k < 0.66) { return vec3<f32>(0.42, 0.35, 0.25); } let c = 0.5 + 0.5 * cos(6.283 * (r * 3.0 + vec3<f32>(0.0, 0.33, 0.67))); return mix(vec3<f32>(0.3), c, 0.6) * 0.62; }
// silhouette humaine : x centré en mètres, y hauteur ; w = 1 si touchée
fn figure(x0: f32, y0: f32, r: f32, sit: bool) -> vec4<f32> {
  let y = select(y0, y0 + 0.42, sit); let x = abs(x0); if (x > 0.3 || y > 1.74 || (sit && y0 < 0.42)) { return vec4<f32>(0.0); } let skin = mix(vec3<f32>(0.56, 0.37, 0.26), vec3<f32>(0.2, 0.11, 0.07), pow(h11(r * 41.0), 2.0));
  if (y > 1.46) { let e = length(vec2<f32>(x0, (y - 1.6) * 0.78)); if (e < 0.1) { return vec4<f32>(select(skin, vec3<f32>(0.03, 0.024, 0.02), y > 1.655 || (x > 0.066 && h11(r * 7.0) < 0.6)), 1.0); } if (y < 1.52 && x < 0.055) { return vec4<f32>(skin * 0.8, 1.0); } return vec4<f32>(0.0); }
  if (y > 0.86) { let h = mix(0.135, 0.19, smoothstep(0.95, 1.36, y)) * smoothstep(1.52, 1.38, y); if (x < h) { return vec4<f32>(cloth(r) * (1.0 - 0.5 * x / 0.2), 1.0); } if (x < h + 0.075 && x > h + 0.008 && y < 1.4) { return vec4<f32>(select(skin, cloth(r), y > 1.18), 1.0); } return vec4<f32>(0.0); }
  if (x > 0.018 && x < 0.135) { return vec4<f32>(select(vec3<f32>(0.035, 0.04, 0.07), vec3<f32>(0.2, 0.17, 0.13), h11(r * 23.0) > 0.7), 1.0); } return vec4<f32>(0.0);
}
// mobilier à mi-profondeur selon le type de boutique ; x centré sur 1,15 m
fn fitting(ty: i32, x: f32, y: f32, r: f32, gx: f32) -> vec4<f32> {
  let a = abs(x);
  if (ty == 0 || ty == 7 || ty == 8) { if (y < 1.45 && a < 0.5) { return vec4<f32>(wares(vec2<f32>(gx, y), r, select(0.32, 0.24, ty == 7)), 1.0); } return vec4<f32>(0.0); }
  if (ty == 1 || ty == 3 || ty == 12) { if (y > 0.7 && y < 0.75 && a < 0.46) { return vec4<f32>(select(vec3<f32>(0.72, 0.7, 0.66), vec3<f32>(0.34, 0.2, 0.11), ty != 1), 1.0); } if (y < 0.7 && a < 0.035) { return vec4<f32>(0.08, 0.08, 0.085, 1.0); } if (y > 0.75 && y < 0.86 && abs(a - 0.2) < 0.05) { return vec4<f32>(0.82, 0.8, 0.74, 1.0); } if (y > 0.4 && y < 0.45 && a > 0.36 && a < 0.56) { return vec4<f32>(0.5, 0.12, 0.08, 1.0); } return vec4<f32>(0.0); }
  if (ty == 2) { if (y > 0.55 && y < 1.4 && a < 0.47) { let k = floor(gx / 0.055); return vec4<f32>(cloth(h11(k * 0.31 + r * 9.0)) * (0.55 + 0.45 * fract(gx / 0.055)), 1.0); } if (abs(y - 1.46) < 0.012 && a < 0.5) { return vec4<f32>(0.5, 0.5, 0.52, 1.0); } if (y < 0.55 && abs(a - 0.45) < 0.012) { return vec4<f32>(0.4, 0.4, 0.42, 1.0); } return vec4<f32>(0.0); }
  if (ty == 4) { if (y > 0.45 && y < 1.15 && a < 0.27) { return vec4<f32>(0.06, 0.055, 0.055, 1.0); } if (y < 0.45 && a < 0.05) { return vec4<f32>(0.55, 0.56, 0.58, 1.0); } return vec4<f32>(0.0); }
  if (y < 0.98 && a < 0.56) { // comptoir vitré
    if (y > 0.93) { return vec4<f32>(0.8, 0.8, 0.78, 1.0); } if (y > 0.5 && ty != 9) { let k = h21(vec2<f32>(floor(gx / 0.09), floor(y / 0.14) + r * 40.0)); if (ty == 10) { return vec4<f32>(mix(vec3<f32>(0.62, 0.36, 0.12), vec3<f32>(0.85, 0.66, 0.36), k) * (0.5 + 0.7 * fract(y / 0.14)), 1.0); } if (ty == 6) { return vec4<f32>(mix(vec3<f32>(0.3, 0.02, 0.03), vec3<f32>(1.6, 1.15, 0.42), step(0.55, k)), 1.0); } return vec4<f32>(mix(vec3<f32>(0.55, 0.62, 0.68), vec3<f32>(0.08, 0.1, 0.14), step(0.5, k)), 1.0); }
    return vec4<f32>(select(vec3<f32>(0.62, 0.6, 0.56), vec3<f32>(0.33, 0.21, 0.13), h11(r * 5.0) < 0.5), 1.0); }
  return vec4<f32>(0.0);
}
// pièce fictive derrière une vitre : couleur vue dans la direction d (repère du mur, z vers l'intérieur). shop : 0 logement ou bureau, 1 + type sinon
fn room(p: vec2<f32>, d: vec3<f32>, seed: f32, size: vec3<f32>, shop: f32, time: f32) -> vec3<f32> {
  let cell = floor(p / size.xy); let q = fract(p / size.xy) * size.xy; let s = h11(seed * 1.7 + cell.x * 3.1 + cell.y * 7.7); let ty = i32(shop) - 1; let isShop = shop > 0.5; let warmT = ty == 1 || ty == 3 || ty == 6 || ty == 10 || ty == 12;
  let tx = select((0.0 - q.x) / min(d.x, -1e-4), (size.x - q.x) / max(d.x, 1e-4), d.x > 0.0); let tyy = select((0.0 - q.y) / min(d.y, -1e-4), (size.y - q.y) / max(d.y, 1e-4), d.y > 0.0); let tz = size.z / max(d.z, 1e-3);
  let t = min(tz, min(tx, tyy)); let h = vec3<f32>(q, 0.0) + d * t; let pal = h11(s * 71.0); var wall = mix(vec3<f32>(0.66, 0.6, 0.52), vec3<f32>(0.5, 0.57, 0.6), s); if (isShop) { wall = mix(vec3<f32>(0.74, 0.71, 0.66), vec3<f32>(0.6, 0.66, 0.66), pal); if (ty == 3) { wall = mix(vec3<f32>(0.2, 0.12, 0.07), vec3<f32>(0.1, 0.2, 0.15), step(0.5, pal)); } else if (ty == 12) { wall = vec3<f32>(0.1, 0.07, 0.06); } else if (ty == 6) { wall = vec3<f32>(0.34, 0.05, 0.05); } else if (ty == 4) { wall = mix(vec3<f32>(0.72, 0.6, 0.6), vec3<f32>(0.6, 0.7, 0.68), pal); } else if (ty == 11) { wall = vec3<f32>(0.42, 0.5, 0.38); } } var c = wall; var dep = h.z;
  if (t == tyy) {
    if (d.y < 0.0) { let f = fract(h.xz / 0.6); let ln = step(0.04, f.x) * step(0.04, f.y); c = mix(vec3<f32>(0.36, 0.28, 0.2), vec3<f32>(0.55, 0.53, 0.5), step(0.5, pal)) * (0.75 + 0.25 * ln); }
    else { c = vec3<f32>(0.62); if (isShop && (ty == 3 || ty == 12)) { c = vec3<f32>(0.07, 0.06, 0.05); let f = fract(h.xz / vec2<f32>(1.1, 1.2)) - 0.5; if (length(f) < 0.09) { c = vec3<f32>(3.2, 2.2, 1.1); } } else { let f = abs(fract(h.xz / vec2<f32>(1.6, 1.3)) - 0.5); if (f.x < 0.3 && f.y < 0.07) { c = vec3<f32>(2.6, 2.5, 2.3); } } }
  } else if (t == tz || isShop) {
    let g = select(vec2<f32>(h.z + 3.7, h.y), h.xy, t == tz); c = wall * 0.9;
    if (!isShop) { if (g.y < 0.95 && h21(vec2<f32>(floor(g.x / 1.1), s * 90.0)) > 0.4) { c = mix(vec3<f32>(0.3, 0.2, 0.13), vec3<f32>(0.25, 0.32, 0.38), h11(s * 31.0)); } if (g.y > 1.4 && g.y < 2.0 && fract(g.x / 1.7 + s) < 0.35) { c = vec3<f32>(0.45, 0.35, 0.25); } }
    else if (ty == 0 || ty == 7 || ty == 8 || ty == 13) { if (g.y < 2.15) { c = wares(g, s, select(select(0.36, 0.27, ty == 7), 0.42, ty == 8)); if (ty == 13) { c = mix(c, vec3<f32>(0.75, 0.78, 0.76), 0.5); } } else if (g.y > 2.3 && g.y < 2.75) { let k = floor(g.x / 0.9); c = select(vec3<f32>(0.9, 0.85, 0.72), vec3<f32>(0.75, 0.16, 0.12), h11(k + s * 9.0) < 0.4) * select(1.0, 0.75, fract(g.x / 0.9) < 0.04); } if (ty == 13 && g.y > 2.2 && abs(g.x - size.x * 0.5) < 0.3) { let e = abs(vec2<f32>(g.x - size.x * 0.5, g.y - 2.55)); if (min(e.x, e.y) < 0.08 && max(e.x, e.y) < 0.24) { c = vec3<f32>(0.05, 1.3, 0.35); } } }
    else if (ty == 1) { if (g.y < 1.5) { let f = fract(g / 0.2); c = vec3<f32>(0.76, 0.77, 0.74) * select(1.0, 0.7, f.x < 0.06 || f.y < 0.06); } else if (g.y > 1.95 && g.y < 2.75) { let k = floor(g.x / 0.78); let u = vec2<f32>(fract(g.x / 0.78) - 0.5, (g.y - 2.35) / 0.8); let rr = h11(k * 3.7 + s * 40.0); c = select(select(vec3<f32>(1.5, 1.2, 0.35), vec3<f32>(1.35, 1.3, 1.15), rr > 0.35), vec3<f32>(1.2, 0.18, 0.1), rr > 0.75); if (length(u * vec2<f32>(1.0, 1.05) + vec2<f32>(0.0, 0.08)) < 0.27) { c = mix(vec3<f32>(0.85, 0.45, 0.14), vec3<f32>(0.5, 0.2, 0.07), h21(floor(u * 14.0) + rr)); } if (u.y > 0.32 && fract(u.x * 9.0) < 0.7) { c = vec3<f32>(0.2, 0.05, 0.03); } } }
    else if (ty == 2) { if (g.y > 0.35 && g.y < 2.2) { let y2 = fract((g.y - 0.35) / 0.93); let k = floor(g.x / 0.062); if (y2 < 0.86) { c = cloth(h11(k * 0.17 + floor((g.y - 0.35) / 0.93) * 5.0 + s * 9.0)) * (0.5 + 0.5 * fract(g.x / 0.062)); } } else { c = vec3<f32>(0.78, 0.76, 0.72); } }
    else if (ty == 3 || ty == 12) { if (g.y > 1.1 && g.y < 2.3) { let sh = fract((g.y - 1.1) / 0.4); let k = floor(g.x / 0.085); let b = h21(vec2<f32>(k, floor((g.y - 1.1) / 0.4) + s * 20.0)); if (sh > 0.93) { c = vec3<f32>(0.4, 0.26, 0.14); } else if (sh < 0.45 + 0.35 * b && fract(g.x / 0.085) > 0.2) { c = mix(vec3<f32>(0.5, 0.26, 0.06), vec3<f32>(0.1, 0.3, 0.14), step(0.6, b)) * select(0.9, 1.7, ty == 12); } else { c = wall * select(1.3, 5.0, ty == 12); } } }
    else if (ty == 4) { let f = fract(g.x / 1.25) - 0.5; if (g.y > 0.85 && g.y < 2.05 && abs(f) < 0.34) { c = vec3<f32>(0.5, 0.56, 0.58) * (0.8 + 0.5 * fract(g.x * 0.7 + g.y * 0.4)); if (abs(f) > 0.3) { c = vec3<f32>(1.9, 1.7, 1.4); } } else if (g.y < 0.85 && g.y > 0.72) { c = vec3<f32>(0.8); } }
    else if (ty == 5) { let f = fract(vec2<f32>(g.x / 0.72, (g.y - 0.7) / 0.5)); if (g.y > 0.7 && g.y < 2.2 && f.x > 0.08 && f.x < 0.92 && f.y > 0.1 && f.y < 0.9) { let k = h21(floor(vec2<f32>(g.x / 0.72, (g.y - 0.7) / 0.5)) + s * 9.0); let ph = time * 0.25 + k * 9.0; c = (0.5 + 0.5 * cos(6.283 * (k + floor(ph) * 0.37 + vec3<f32>(0.0, 0.3, 0.6) + f.y * 0.3))) * 1.5; } else { c = vec3<f32>(0.85, 0.87, 0.9); } }
    else if (ty == 6) { let f = fract(vec2<f32>(g.x / 0.8, (g.y - 0.9) / 0.6)); if (g.y > 0.9 && g.y < 2.1 && f.x > 0.1 && f.x < 0.9 && f.y > 0.12 && f.y < 0.88) { let k = h21(floor(g / 0.07) + s * 9.0); c = mix(vec3<f32>(0.9, 0.55, 0.2), vec3<f32>(2.2, 1.6, 0.6), step(0.6, k)); } }
    else if (ty == 10) { if (g.y > 0.5 && g.y < 2.1) { let f = fract(vec2<f32>(g.x / 0.16, g.y / 0.36)); let k = h21(floor(vec2<f32>(g.x / 0.16, g.y / 0.36)) + s * 9.0); if (f.y > 0.9) { c = vec3<f32>(0.4, 0.26, 0.15); } else if (length((f - vec2<f32>(0.5, 0.25)) * vec2<f32>(1.0, 1.5)) < 0.44) { c = mix(vec3<f32>(0.75, 0.42, 0.13), vec3<f32>(0.95, 0.72, 0.4), k); } else { c = vec3<f32>(0.16, 0.1, 0.06); } } }
    else if (ty == 11) { if (g.y < 2.3) { let k = h21(floor(g / 0.08) + s * 30.0); c = select(vec3<f32>(0.08, 0.2, 0.05) * (0.6 + k), 0.45 + 0.45 * cos(6.283 * (k * 3.0 + vec3<f32>(0.0, 0.35, 0.2))), k > 0.62); } }
    else { let u = vec2<f32>(g.x - size.x * 0.5, g.y - 1.9); if (abs(u.x) < 0.9 && abs(u.y) < 0.2 && t == tz) { c = select(vec3<f32>(0.1, 0.2, 0.42), vec3<f32>(1.4), fract(u.x * 6.0) < 0.55 && abs(u.y) < 0.1); } else if (g.y > 1.0 && g.y < 1.8 && fract(g.x / 1.3 + s) < 0.4) { c = mix(vec3<f32>(0.7, 0.72, 0.7), vec3<f32>(0.25, 0.42, 0.55), h11(floor(g.x / 1.3 + s) + s)); } }
  }
  if (isShop) { // trois plans de mobilier, clients et vendeurs qui bougent
    for (var k = 0; k < 3; k++) { let fk = f32(k); let z = size.z * (0.2 + 0.24 * fk); let tm = z / max(d.z, 1e-3); if (tm >= t) { continue; } let g = q + d.xy * tm; if (g.x < 0.05 || g.x > size.x - 0.05) { continue; } let u = g.x / 1.15 + fk * 0.37; let i = floor(u); let r = h21(vec2<f32>(i + cell.x * 7.0, s * 30.0 + fk)); let x = (fract(u) - 0.5) * 1.15;
      let diner = ty == 1 || ty == 3 || ty == 12; if (r < 0.44) { let m = select(0.2, 0.035, diner) * sin(time * (0.25 + 0.5 * r) + r * 60.0); let off = select(0.0, 0.3 * select(-1.0, 1.0, r > 0.2), diner); let f = figure(x - m - off, g.y, r + 0.013, diner && r < 0.34); if (f.w > 0.5) { c = f.rgb; dep = z; break; } }
      if (r > select(0.42, 0.12, diner)) { let f = fitting(ty, x, g.y, r, g.x); if (f.w > 0.5) { c = f.rgb; dep = z; break; } }
      if ((ty == 3 || ty == 12 || ty == 1) && k == 1) { let e = length(vec2<f32>(x, (g.y - 2.15) * 1.3)); if (e < 0.13) { c = vec3<f32>(3.4, 2.3, 1.1); dep = 0.0; break; } if (abs(x) < 0.008 && g.y > 2.15) { c = vec3<f32>(0.03); dep = z; break; } } } }
  let tone = select(vec3<f32>(1.0), select(vec3<f32>(0.94, 1.0, 1.04), vec3<f32>(1.12, 0.96, 0.76), warmT), isShop); return c * tone * (1.0 - 0.45 * dep / size.z);
}
const STY = array<vec4<f32>, ${STYLES.length}>(${STYLES.map((s) => `vec4<f32>(${f(s.bay)}, ${f(s.fh)}, ${f(s.w)}, ${f(s.h)})`).join(', ')});
const STZ = array<vec4<f32>, ${STYLES.length}>(${STYLES.map((s) => `vec4<f32>(${f(s.sill)}, ${f(s.d)}, ${f(s.t)}, 0.0)`).join(', ')});
const TSZ = array<f32, ${SIZES.length}>(${SIZES.map(f).join(', ')});
const SHUT = array<vec3<f32>, ${SHUTTERS.length}>(${SHUTTERS.map((c) => `vec3<f32>(${[16, 8, 0].map((k) => f((((c >> k) & 255) / 255) ** 2.2)).join(', ')})`).join(', ')});
`);

const shutters = wgsl(`${SHUT_WGSL}
fn slats(uv: vec2<f32>, fw: vec2<f32>, r: f32) -> vec4<f32> { // rideau métallique : lames de 9 cm, teinte galvanisée ou peinte
  let y = uv.y / 0.09; let fy = clamp(fw.y / 0.09, 0.0, 1.0); let t = fract(y); var c = vec3<f32>(0.36, 0.38, 0.39); if (r > 0.86) { c = vec3<f32>(0.09, 0.2, 0.3); } else if (r > 0.74) { c = vec3<f32>(0.42, 0.38, 0.29); } else if (r > 0.64) { c = vec3<f32>(0.12, 0.24, 0.18); }
  return vec4<f32>(c * mix(mix(0.5, 1.08, t), 0.8, fy) * (0.86 + 0.24 * vn(uv * vec2<f32>(0.9, 0.35) + r * 40.0)), mix(0.5, 0.1, t) * (1.0 - fy));
}
`);

/**
 * Surface du monde. Sortie : colonnes = [albédo, rugosité], [normale monde, métal], [émission, occlusion], [ , , , opacité].
 */
export const surface = wgslFn(`
fn worldSurface(tA: texture_2d_array<f32>, sA: sampler, tN: texture_2d_array<f32>, sN: sampler, wp: vec3<f32>, n0: vec3<f32>, uv: vec2<f32>, tint: vec4<f32>, mt: vec4<f32>, eye: vec3<f32>, night: f32, time: f32, wet: f32, hour: f32) -> mat4x4<f32> {
  let id = i32(round(mt.x)); let sty = i32(round(mt.y)); let seed = round(mt.z); let flag = i32(round(mt.w));
  let N0 = normalize(n0); let V = normalize(eye - wp); let dist = distance(eye, wp); let N = select(N0, -N0, dot(N0, V) < -0.12); /* toile ou feuille vue de dos : la normale suit l'œil */
  var T = vec3<f32>(1.0, 0.0, 0.0); if (abs(N.y) < 0.98) { T = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), N)); } let B = cross(N, T);
  let dx = dpdx(uv); let dy = dpdy(uv); let fw = abs(dx) + abs(dy);
  let base = lin(tint.rgb); var alb = base; var rough = 0.8; var metal = 0.0; var nor = N; var em = vec3<f32>(0.0); var ao = 1.0; var mir = vec4<f32>(0.0);
  let Vt = vec3<f32>(dot(V, T), dot(V, B), max(dot(V, N), 0.08));
  if (id < 18) {
    let k = 1.0 / TSZ[id]; let p = uv * k; let a = textureSampleGrad(tA, sA, p, id, dx * k, dy * k); let n = textureSampleGrad(tN, sN, p, id, dx * k, dy * k);
    let av = textureSampleLevel(tA, sA, p, id, 9.0).rgb; var cal = vec3<f32>(1.0); /* albédos ramenés à des valeurs mesurées : bitume usé, gazon, béton patiné */ if (id == 0) { cal = vec3<f32>(1.5, 1.41, 1.32); } else if (id == 5) { cal = vec3<f32>(0.74, 0.6, 1.0); } else if (id == 11) { cal = vec3<f32>(0.8); } else if (id == 15) { cal = vec3<f32>(0.82); } let ff = max(smoothstep(18.0, 140.0, dist) * select(0.9, 0.55, flag == 2), select(0.0, 0.5, id == 9)); alb = mix(a.rgb, av, ff) * base; rough = a.a; var nx = n.xy * 2.0 - 1.0; ao = n.a;
    if (flag == 2) { // sols : une deuxième échelle casse la répétition, une troisième salit
      let q = vec2<f32>(p.y * 0.31 - p.x * 0.17, p.x * 0.31 + p.y * 0.17); let a2 = textureSampleGrad(tA, sA, q, id, dx * k * 0.35, dy * k * 0.35).rgb; let g = vn(wp.xz * 0.11) * 0.65 + vn(wp.xz * 0.47) * 0.35;
      if (id == 0 || id == 1 || id == 5 || id == 6 || id == 7) { alb = mix(alb, mix(a2, av, ff) * base, 0.45); }
      alb *= 0.84 + 0.3 * g; if (id == 0) { alb *= 0.92 + 0.16 * vn(wp.xz * 0.03); rough -= 0.1 * g; }
      let pud = smoothstep(0.3, 0.5, vn(wp.xz * 0.21) * 0.7 + vn(wp.xz * 0.9) * 0.3 - n.b * 0.25) * wet; alb *= 1.0 - 0.42 * wet; rough = mix(mix(rough, 0.3, wet), 0.04, pud); alb *= cal; nx *= 1.0 - 0.95 * pud; mir = vec4<f32>(vec3<f32>(0.022), wet * mix(0.45, 1.0, pud));
    }
    if (flag != 2) { alb *= cal; } nor = normalize(N + (T * nx.x + B * nx.y) * select(1.0, 0.7, id == 9));
  } else if (id == ${M.facade}) {
    let s = STY[sty]; let z = STZ[sty]; let cell = floor(uv); let q = uv - cell; let r = h21(cell + vec2<f32>(seed * 1.31, seed * 0.77)); let k = 1.0 / TSZ[9]; let m = uv * s.xy;
    let a = textureSampleGrad(tA, sA, m * k, 9, dx * s.xy * k, dy * s.xy * k); let wallc = mix(a.rgb, textureSampleLevel(tA, sA, m * k, 9, 9.0).rgb, max(smoothstep(18.0, 140.0, dist) * 0.9, 0.5)) * base; let far = smoothstep(0.35, 1.1, max(fw.x, fw.y));
    let lo = vec2<f32>(0.5 - s.z * 0.5, z.x); let hi = vec2<f32>(0.5 + s.z * 0.5, select(min(0.97, z.x + s.w), 2.0, s.w > 1.0)); let sh = -Vt.xy / Vt.z * z.y / s.xy; let w = rect(q, lo, hi, fw); let w2 = rect(q + sh, lo, hi, fw); let pane = w * w2;
    var glass = vec3<f32>(0.035, 0.045, 0.05); var gr = 0.08; var gm = 0.35; let lit = select(0.0, 1.0, h11(r * 57.0 + seed) < 0.34) * night;
    let cur = h11(r * 91.0); if (cur < 0.42 && z.z != 3.0) { glass = mix(vec3<f32>(0.42, 0.39, 0.34), vec3<f32>(0.2, 0.24, 0.27), h11(r * 13.0)) * (0.55 + 0.25 * sin(q.x * 90.0) * (1.0 - min(1.0, fw.x * 30.0))); gr = 0.5; gm = 0.0; }
    if (z.z == 4.0) { let c = SHUT[clamp(flag - 1, 0, ${SHUTTERS.length - 1})]; if (r < 0.72) { let y = fract(q.y * 42.0); glass = c * (0.6 + 0.5 * mix(y, 0.5, clamp(fw.y * 42.0, 0.0, 1.0))); gr = 0.6; gm = 0.0; } }
    if (z.z == 1.0) { glass = wallc * 0.34; gr = 0.9; gm = 0.0; if (fract(q.x + 0.1) < 0.3) { glass *= 0.5; } }
    if (z.z == 3.0) { glass = vec3<f32>(0.035, 0.034, 0.032); gr = 0.9; gm = 0.0; }
    if (z.z == 7.0 || z.z == 8.0) { glass = vec3<f32>(0.05, 0.068, 0.08) * (0.7 + 0.6 * r); gr = 0.1; gm = 0.55; }
    if (z.z == 5.0 && fract(cell.x * 0.5) < 0.4) { let r2 = band(q.y, 0.0, 0.34, fw.y); glass = mix(glass, vec3<f32>(0.2, 0.27, 0.28), r2 * 0.7); }
    var c = mix(wallc, wallc * 0.55, w * (1.0 - w2)); c = mix(c, glass, pane); let cov = min(1.0, s.z) * min(1.0, s.w); var mean = mix(wallc, glass, cov * 0.92);
    if (z.z == 8.0) { let run = floor((cell.y + floor(h11(cell.x * 3.7 + seed) * 4.0)) / 2.0); let k = h21(vec2<f32>(cell.x + seed, run)); let blue = vec3<f32>(0.13, 0.2, 0.36); if (k < 0.36) { c = wallc; } else if (k < 0.5) { c = mix(wallc, blue, rect(q, vec2<f32>(0.04, -1.0), vec2<f32>(0.96, 2.0), fw)); } mean = wallc * 0.55 + blue * 0.14 + glass * 0.31; }
    if (z.z != 1.0 && z.z != 3.0 && s.w < 1.0) { let v = clamp((lo.y - q.y) / max(lo.y, 0.02), 0.0, 1.0); let dr = step(q.y, lo.y) * band(q.x, lo.x - 0.03, hi.x + 0.03, fw.x) * (1.0 - v) * smoothstep(0.35, 0.8, vn(vec2<f32>(m.x * 6.0, cell.y * 3.0 + seed))); c *= 1.0 - 0.3 * dr * (1.0 - far); } /* coulures sous les appuis */
    c *= 1.0 - 0.16 * band(q.y, 0.0, 0.05, fw.y) * (1.0 - far); alb = mix(c, mean, far); let g = mix(pane, cov, far); rough = mix(a.a, gr, g); metal = gm * g; let warm = mix(vec3<f32>(1.0, 0.66, 0.34), vec3<f32>(0.85, 0.92, 1.0), step(0.68, h11(r * 23.0))); let blind = smoothstep(0.0, 0.04, q.y - lo.y - (hi.y - lo.y) * h11(r * 67.0) * step(0.45, h11(r * 5.3))); em = warm * lit * mix(pane * mix(0.42, 1.0, blind) * (0.62 + 0.5 * vn(vec2<f32>(q.x * 5.0 + r * 40.0, q.y * 3.0 + r * 9.0))), cov * 0.72, far) * (0.3 + 0.95 * h11(r * 31.0)) * 1.05;
    let jit = (vec2<f32>(h11(r * 7.0), h11(r * 11.0)) - 0.5) * 0.03 * g * (1.0 - far); nor = normalize(N + T * jit.x + B * jit.y); ao = 1.0 - 0.25 * w * (1.0 - far); if (z.z != 1.0 && z.z != 3.0 && z.z != 4.0) { mir = vec4<f32>(vec3<f32>(0.055) + metal * 0.12, g * 0.9); metal = 0.0; }
  } else if (id == ${M.curtain}) {
    let cell = floor(uv); let q = uv - cell; let r = h21(cell + vec2<f32>(seed * 1.31, seed * 0.77)); let far = smoothstep(0.3, 1.0, max(fw.x, fw.y)); let v3 = fract(seed * 0.173);
    let mul = max(1.0 - band(q.x, 0.035, 0.965, fw.x), (1.0 - band(q.y, 0.02, 0.98, fw.y))); let spH = 0.16 + 0.16 * v3; let sp = band(q.y, 0.0, spH, fw.y); let g0 = base * (0.62 + 0.3 * h11(cell.y * 0.37 + seed));
    var g = mix(g0 * mix(0.9, 1.12, r), g0 * 0.55, mix(sp, spH, far)); g = mix(g, vec3<f32>(0.42, 0.44, 0.45) * mix(0.5, 1.2, v3), mix(mul, 0.09, far)); alb = g; metal = mix(0.82, 0.4, mix(mul, 0.09, far)); rough = 0.09 + 0.1 * v3 + 0.12 * far;
    var veil = 0.0;
    if (sty >= 40) { let ff2 = smoothstep(0.3, 1.0, fw.x); let ffy = smoothstep(0.3, 1.0, fw.y);
      if (sty == 40) { let gx = floor(uv.x / 3.0 + h11(cell.y * 0.71 + seed) * 3.0); let on = step(h21(vec2<f32>(gx, cell.y) + seed), 0.42); veil = mix(mix(on, 0.42, smoothstep(0.3, 1.0, fw.x / 3.0)) * band(q.y, 0.64, 0.98, fw.y), 0.14, ffy); alb = mix(alb, vec3<f32>(0.34, 0.36, 0.37), veil); }
      else if (sty == 41) { veil = mix(1.0 - band(q.x, 0.09, 0.91, fw.x), 0.18, ff2); alb = mix(alb, select(vec3<f32>(0.68, 0.7, 0.69), vec3<f32>(0.3, 0.32, 0.33), flag == 2), veil); }
      else if (sty == 42) { let p6 = vec2<f32>(uv.x, uv.y * 0.95); let s6 = vec2<f32>(1.0, 1.732); let a6 = fract(p6 / s6) * s6 - s6 * 0.5; let b6 = fract((p6 - s6 * 0.5) / s6) * s6 - s6 * 0.5; let o6 = abs(select(b6, a6, dot(a6, a6) < dot(b6, b6))); let e6 = max(o6.x, dot(o6, s6 * 0.5)); let w6 = max(fw.x, fw.y); veil = mix(clamp((e6 - 0.37) / max(w6, 0.001) + 0.5, 0.0, 1.0), 0.45, smoothstep(0.35, 1.1, w6)); alb = mix(alb * 0.6, vec3<f32>(0.34, 0.35, 0.36), veil); }
      else if (sty == 43) { let on = step(h21(vec2<f32>(floor(uv.x / 4.0), cell.y) + seed), 0.4); let gr2 = mix(vec3<f32>(0.05, 0.12, 0.03), vec3<f32>(0.16, 0.26, 0.07), vn(uv * vec2<f32>(7.0, 15.0))); veil = on * band(q.y, 0.0, 0.62, fw.y) * smoothstep(0.25, 0.6, vn(uv * vec2<f32>(2.0, 5.0)) + 0.3 * (0.6 - q.y)) * 0.85; veil = mix(veil, 0.16, max(smoothstep(0.3, 1.0, fw.x / 4.0), ffy)); alb = mix(alb, gr2, veil); }
      else if (sty == 44) { let w4 = max(fw.x, fw.y); let d1 = abs(fract(uv.x * 2.0 + uv.y * 2.0) - 0.5); let d2 = abs(fract(uv.x * 2.0 - uv.y * 2.0) - 0.5); let net = mix(clamp(max(d1, d2) * 5.0 - 1.6, 0.0, 1.0), 0.55, smoothstep(0.1, 0.4, w4)); let plant = smoothstep(0.36, 0.62, vn(uv * vec2<f32>(0.42, 0.13) + seed) * 0.75 + vn(uv * vec2<f32>(2.3, 1.9)) * 0.32); let leaf = mix(vec3<f32>(0.05, 0.13, 0.03), vec3<f32>(0.2, 0.28, 0.06), vn(uv * 6.0)); alb = mix(mix(vec3<f32>(0.03, 0.02, 0.02), base * 0.85, net), leaf, plant * 0.92); veil = 1.0; }
      else if (sty == 46) { let w4 = max(fw.x, fw.y); let d1 = abs(fract(uv.x * 0.5 + uv.y * 0.5) - 0.5); let d2 = abs(fract(uv.x * 0.5 - uv.y * 0.5) - 0.5); veil = mix(clamp((max(d1, d2) - 0.44) / max(w4 * 0.5, 0.001) + 0.5, 0.0, 1.0), 0.2, smoothstep(0.4, 1.4, w4)); alb = mix(alb, vec3<f32>(0.5, 0.53, 0.55), veil); }
      metal *= 1.0 - veil; rough = mix(rough, 0.55, veil); }
    let jit = (vec2<f32>(r, h11(r * 17.0)) - 0.5) * 0.018; nor = normalize(N + (T * jit.x + B * jit.y) * (1.0 - far));
    let room3 = h21(vec2<f32>(floor(cell.x / 3.0), cell.y) + seed); let lit = select(0.0, 1.0, room3 < 0.4) * night * (1.0 - mix(sp, spH, far)) * (1.0 - mix(mul, 0.09, far)); em = mix(vec3<f32>(1.0, 0.72, 0.42), vec3<f32>(0.85, 0.92, 1.0), step(0.55, fract(room3 * 7.0))) * lit * (0.25 + 0.6 * r * r) * (1.0 - veil); mir = vec4<f32>(alb, metal); alb *= 1.0 - 0.94 * metal; metal = 0.0;
  } else if (id == ${M.glass}) {
    let r = h11(seed * 1.93 + 0.7); let d = vec3<f32>(-Vt.x, -Vt.y, Vt.z); let shop = select(0.0, 1.0, sty == 2); var c = room(uv + vec2<f32>(select(r * 3.0, 0.0, sty == 2), 0.0), d, seed, select(vec3<f32>(3.6 + r, 2.9, 3.5), vec3<f32>(5.4, 3.4, 6.5), sty == 2), select(0.0, f32(max(flag, 16) - 15), sty == 2), time) * 0.2; metal = 0.3; rough = 0.05;
    let lit = select(select(0.0, 1.0, h11(seed * 5.7) < 0.45), 1.0, sty == 2 && r < 0.86); if (sty == 0 && r < 0.45) { let open = 0.25 + 0.5 * h11(seed * 3.1); if (fract(uv.x * 0.9) < open || r < 0.2) { c = mix(vec3<f32>(0.5, 0.46, 0.38), vec3<f32>(0.22, 0.27, 0.32), h11(seed * 2.2)) * (0.42 + 0.14 * sin(uv.x * 70.0)); metal = 0.0; rough = 0.35; } }
    alb = c; let warm = mix(vec3<f32>(1.0, 0.68, 0.38), vec3<f32>(0.88, 0.94, 1.0), step(0.6, h11(seed * 8.1))); let ty = f32(max(flag, 16) - 16); let kv = seed - floor(seed / 8.0) * 8.0; var closed = 0.0; if (sty == 2) { closed = shutAt(ty, kv, hour); } em = c * warm * lit * (night * select(2.0, 2.6, sty == 2) + shop * 2.6) * (1.0 - 0.94 * closed); let jit = (vec2<f32>(h11(seed * 7.0), h11(seed * 11.0)) - 0.5) * 0.02; nor = normalize(N + T * jit.x + B * jit.y);
    if (closed > 0.0 && ty != 9.0 && ty != 13.0 && !(ty == 3.0 && kv < 4.0) && uv.y > 3.6 * (1.0 - closed)) { let s = slats(uv, fw, h11(seed * 3.7 + 0.3)); alb = s.rgb; em = vec3<f32>(0.0); metal = 0.15; rough = 0.45; nor = normalize(N + B * s.a); } else { mir = vec4<f32>(vec3<f32>(0.05), 1.0); metal = 0.0; }
  } else if (id == ${M.shopfront}) {
    if (sty == 1) { let u = fract(uv.x / 6.2) * 6.2; let col = max(band(u, 0.0, 0.42, fw.x), band(u, 5.9, 6.2, fw.x)); let beam = smoothstep(3.3, 3.4, uv.y); let c = room(vec2<f32>(uv.x, uv.y), vec3<f32>(-Vt.x, -Vt.y, Vt.z), floor(uv.x / 6.2) + seed, vec3<f32>(6.2, 3.6, 4.3), 1.0 + floor(h11(floor(uv.x / 6.2) * 3.3 + seed) * 13.9), time); alb = mix(c * 0.42 + base * 0.06, base * 0.9, max(col, beam)); em = c * vec3<f32>(1.0, 0.75, 0.45) * night * 1.1 * (1.0 - max(col, beam)); rough = 0.8; }
    else if (sty == 5) { let u = fract(uv.x / 6.0) * 6.0; let col = max(band(u, 0.0, 0.45, fw.x), smoothstep(3.0, 3.1, uv.y)); let c = room(uv, vec3<f32>(-Vt.x, -Vt.y, Vt.z), floor(uv.x / 6.0) + seed, vec3<f32>(6.0, 3.4, 7.0), 2.0, time); alb = mix(c * 0.4, base * 0.85, col); em = c * (0.12 + night * 1.1) * (1.0 - col); rough = 0.85; }
    else if (sty == 4) { let u = fract(uv.x / 6.6) * 6.6; let col = band(u, 0.0, 0.5, fw.x); alb = mix(base * 0.2, base * 0.85, col); em = vec3<f32>(0.8, 0.95, 1.0) * 0.16 * night * (1.0 - col); rough = 0.9; }
    else { let bw = select(5.2, 3.2, sty == 3); let i = floor(uv.x / bw); let u = fract(uv.x / bw) * bw; let r = h21(vec2<f32>(i, seed)); let fr = max(1.0 - band(u, 0.1, bw - 0.1, fw.x), band(fract(uv.x / 1.6), 0.0, 0.04, fw.x / 1.6)); let c = room(uv, vec3<f32>(-Vt.x, -Vt.y, Vt.z), seed + i, vec3<f32>(bw, 4.4, 5.0), select(1.0 + floor(r * 13.9), 0.0, sty == 3), time); alb = mix(c * 0.24, vec3<f32>(0.2), fr); rough = 0.1; metal = 0.3 * (1.0 - fr); em = c * mix(vec3<f32>(1.0, 0.8, 0.55), vec3<f32>(0.9, 0.95, 1.0), r) * (1.0 - fr) * (night * select(1.7, 0.55, sty == 3) + select(0.28, 0.12, sty == 3)) * select(1.0, 1.0 - 0.55 * smoothstep(3.0, 11.0, uv.y), sty == 3);
      if (sty == 0) { let cl = shutAt(floor(r * 13.9), floor(fract(r * 53.0) * 8.0), hour); if (cl > 0.0 && uv.y < 3.3 && uv.y > 3.3 * (1.0 - cl)) { let s = slats(uv, fw, fract(r * 17.0)); alb = mix(s.rgb, vec3<f32>(0.2), 1.0 - band(u, 0.1, bw - 0.1, fw.x)); em = vec3<f32>(0.0); rough = 0.45; metal = 0.1; nor = normalize(N + B * s.a); } }
      if (sty == 0 && uv.y > 3.3 && uv.y < 4.1) { let sc = vec3<f32>(h11(r * 9.0 + 0.1), h11(r * 19.0), h11(r * 29.0)); alb = mix(vec3<f32>(0.4), sc, 0.55) * 0.6; em = alb * night * 0.8; rough = 0.5; metal = 0.0; } }
  } else if (id == ${M.goods}) { // marchandises : 0 fruits, 1 fleurs, 2 vêtements pendus, 3 babioles, 4 ardoise, 5 cuisine d'échoppe
    let px = max(fw.x, fw.y); rough = 0.6;
    if (sty == 0) { let row = floor(uv.y / 0.062); let c = vec2<f32>(uv.x / 0.072 + 0.5 * fract(row * 0.5) * 2.0, uv.y / 0.062); let f = fract(c) - 0.5; let e = length(f) / 0.52; let k = h21(floor(c) + seed); let col = base * (0.72 + 0.5 * k); let far = smoothstep(0.02, 0.08, px); alb = mix(select(base * 0.08, col, e < 1.0), base * 0.72, far); nor = normalize(N + (T * f.x + B * f.y) * 1.7 * step(e, 1.0) * (1.0 - far)); rough = 0.38; }
    else if (sty == 1) { let k = h21(floor(uv / 0.05) + seed * 1.7); let hue = h11(seed * 3.1); let c = 0.5 + 0.5 * cos(6.283 * (hue + 0.12 * k + vec3<f32>(0.0, 0.33, 0.67))); alb = select(mix(c, vec3<f32>(0.8, 0.75, 0.7), 0.25) * 0.8, vec3<f32>(0.05, 0.16, 0.04) * (0.6 + k), k < 0.42); alb = mix(alb, c * 0.45 + vec3<f32>(0.02, 0.07, 0.02), smoothstep(0.02, 0.08, px)); }
    else if (sty == 2) { let k = floor(uv.x / 0.17); let x = fract(uv.x / 0.17) - 0.5; let r = h11(k * 0.37 + seed * 1.9); let H = 1.1; let top = H - 0.05 - abs(x) * 0.2; let hem = 0.06 + 0.42 * h11(r * 17.0); let wid = select(0.47, 0.36, uv.y < hem + (top - hem) * 0.62); let on = f32(uv.y < top && uv.y > hem && abs(x) < wid); let c = cloth(r); let far = smoothstep(0.05, 0.16, px); let st = select(1.0, 0.55 + 0.45 * step(0.5, fract(uv.y * 14.0)), h11(r * 43.0) < 0.2); let fold = 0.72 + 0.28 * sin(x * 22.0 + r * 9.0 + uv.y * 2.0); alb = mix(mix(vec3<f32>(0.035, 0.03, 0.03), c * fold * st, on), vec3<f32>(0.2, 0.18, 0.17), far * 0.8); nor = normalize(N + T * cos(x * 22.0 + r * 9.0) * 0.35 * on * (1.0 - far)); rough = 0.9; }
    else if (sty == 3) { let c = uv / vec2<f32>(0.115, 0.1); let f = fract(c); let k = h21(floor(c) + seed * 2.3); let c0 = 0.5 + 0.5 * cos(6.283 * (k * 3.3 + vec3<f32>(0.0, 0.33, 0.67))); let e = max(abs(f.x - 0.5), abs(f.y - 0.5)); let far = smoothstep(0.03, 0.12, px); alb = mix(select(mix(vec3<f32>(0.4), c0, 0.7) * (0.35 + 0.5 * h11(k * 31.0)) * select(1.0, 1.5, length(f - 0.4) < 0.16), vec3<f32>(0.04), e > 0.44), vec3<f32>(0.24, 0.2, 0.17), far); nor = normalize(N + (T * (f.x - 0.5) + B * (f.y - 0.5)) * 0.8 * (1.0 - far)); rough = 0.4; }
    else if (sty == 4) { let e = min(min(uv.x, 0.58 - uv.x), min(uv.y, 0.95 - uv.y)); let row = floor(uv.y / 0.085); let on = step(0.3, fract(uv.y / 0.085)) * step(fract(uv.y / 0.085), 0.72) * step(0.08, uv.x) * step(uv.x, 0.2 + 0.32 * h11(row + seed)) * step(0.3, h11(floor(uv.x / 0.018) + row * 9.0 + seed)); alb = select(mix(base, select(vec3<f32>(0.75), vec3<f32>(0.8, 0.6, 0.15), row > 7.0), on * 0.85), vec3<f32>(0.3, 0.18, 0.09), e < 0.03); rough = 0.8; }
    else { let d = vec3<f32>(-Vt.x, -Vt.y, Vt.z); let sh = uv + d.xy / d.z * 0.5; let f = fract(uv / 0.15); var c = vec3<f32>(0.74, 0.75, 0.72) * select(1.0, 0.72, f.x < 0.07 || f.y < 0.07); let k = floor(sh.x / 0.2); let r = h11(k * 1.7 + seed); if (sh.y > 0.75 && sh.y < 1.3 && abs(fract(sh.x / 0.2) - 0.5) < 0.3 && r < 0.75) { c = select(vec3<f32>(0.42, 0.13, 0.035), vec3<f32>(0.75, 0.52, 0.2), r < 0.3) * (0.6 + 0.6 * fract(sh.x / 0.2)); } if (sh.y < 0.4 && fract(sh.x / 0.55) < 0.75) { c = vec3<f32>(0.42, 0.43, 0.44) * (0.6 + 0.6 * fract(sh.x / 0.55)); } if (abs(sh.y - 1.34) < 0.015) { c = vec3<f32>(0.5); } alb = c * 0.5; em = c * vec3<f32>(1.0, 0.93, 0.8) * (0.18 + night * 0.9); rough = 0.5; }
  } else if (id == ${M.marking}) {
    let k = 1.0 / TSZ[0]; let a = textureSampleGrad(tA, sA, uv * k, 0, dx * k, dy * k); let wear = smoothstep(0.3, 0.75, vn(wp.xz * 1.7) * 0.6 + vn(wp.xz * 9.0) * 0.4); alb = mix(base * (0.72 + 0.4 * a.r), a.rgb, wear * 0.42); rough = 0.62; alb *= 1.0 - 0.35 * wet; rough = mix(rough, 0.3, wet);
  } else if (id == ${M.louvre}) {
    let per = select(select(0.055, 0.04, sty == 0), 0.09, sty == 2); let y = uv.y / per; let fy = clamp(fw.y / per, 0.0, 1.0); let t = fract(y); alb = base * mix(mix(0.42, 1.08, t), 0.75, fy); nor = normalize(N + B * mix(0.55, 0.12, t) * (1.0 - fy)); rough = select(0.62, 0.4, sty == 2);
  } else if (id == ${M.light}) {
    var on = 1.0; if (sty >= 2) { let ph = fract(time / 46.0 + seed / 255.0 + select(0.0, 0.5, flag > 60)); let g = ph < 0.4; let y = ph >= 0.4 && ph < 0.46; if (sty == 2) { on = f32(g); } else if (sty == 3) { on = f32(y); } else if (sty == 4) { on = f32(!g && !y); } else if (sty == 5) { on = f32(ph > 0.5 && ph < 0.9); } else { on = f32(!(ph > 0.5 && ph < 0.9)); } let c = length(uv - 0.5); let disc = 1.0 - smoothstep(0.44, 0.5, c); alb = base * 0.08; em = base * on * disc * 5.0; rough = 0.3; }
    else if (sty == 1) { alb = base * 0.7; em = base * vec3<f32>(1.0, 0.8, 0.55) * night * 2.2; if (seed > 254.0) { em = base * vec3<f32>(0.05, 0.22, 1.2) * night * 0.9 + base * (1.0 - night) * 0.35; } } else { alb = base * 0.8; em = base * night * 14.0; rough = 0.4; }
  } else if (id == ${M.screen} && sty == 3) { // enseigne tournante de barbier
    let k = fract(uv.x / 0.565 + uv.y * 3.2 - time * 0.45) * 4.0; let c = select(select(vec3<f32>(0.85), vec3<f32>(0.04, 0.12, 0.5), k > 3.0), vec3<f32>(0.7, 0.03, 0.03), k > 1.0 && k < 2.0); alb = c * 0.6; em = c * (0.2 + night * 0.8); rough = 0.15;
  } else if (id == ${M.screen}) {
    let p = uv * select(0.35, 0.9, sty == 1); let t = floor(time / 6.0) + seed; let a = vn(p * 2.0 + t * 7.0); let b = vn(p * 3.1 - t * 3.0 + time * 0.06); let c0 = 0.5 + 0.5 * cos(6.283 * (vec3<f32>(0.0, 0.33, 0.67) + h11(t) + a * 0.5)); let bar = step(0.55, fract(p.y * 1.3 + h11(t * 3.0))); let c = mix(c0, vec3<f32>(0.95), bar * step(0.4, b) * 0.8); alb = c * 0.12; em = c * mix(0.9, 1.8, night) * select(1.0, 0.7, sty == 1); rough = 0.25;
  } else if (id == ${M.gloss}) { rough = select(0.25, f32(sty) / 255.0, sty > 0); metal = 0.0; if (flag == 2) { nor = normalize(vec3<f32>((vn(wp.xz * 1.5 + time * 0.5) - 0.5) * 0.16, 1.0, (vn(wp.zx * 1.7 - time * 0.4) - 0.5) * 0.16)); rough = 0.03; } }
  else if (id == ${M.steel}) { if (sty == 1) { alb = base * 0.5; rough = 0.08; metal = 0.55; } else { rough = 0.42; metal = 0.55; } }
  else if (id == ${M.dark}) { alb = base * 0.14 * (0.6 + 0.4 * uv.y / 3.0); rough = 1.0; em = vec3<f32>(0.75, 0.9, 1.0) * night * 0.07; }
  else { rough = select(0.7, f32(sty) / 255.0, sty > 0); }
  // Salissures : pied de mur humide et coulures, seulement sur les murs
  if (abs(N.y) < 0.3 && id != ${M.curtain} && id != ${M.light} && id != ${M.screen}) { let g = vn(vec2<f32>(dot(wp, T), wp.y) * vec2<f32>(1.6, 0.5)); alb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.9 + g, wp.y)) * step(0.0, wp.y);
    if (id == ${M.facade} || id < 18 || id == ${M.paint}) { /* climat tropical : traînées de pluie et voile grisâtre, jamais deux pans identiques */ let hz = dot(wp, T); let nf = 1.0 - smoothstep(60.0, 220.0, dist); let big = vn(vec2<f32>(hz * 0.19 + seed, wp.y * 0.13)); let st = vn(vec2<f32>(hz * 2.7 + seed * 3.0, wp.y * 0.15)) * 0.62 + vn(vec2<f32>(hz * 8.0, wp.y * 0.45)) * 0.38; let dirt = mix(0.12, smoothstep(0.46, 0.86, st * 0.72 + big * 0.42), nf); alb *= mix(vec3<f32>(1.0), vec3<f32>(0.66, 0.645, 0.58), dirt * 0.55) * (0.9 + 0.16 * big); rough = min(1.0, rough + 0.1 * dirt); } }
  // Relief filtré au loin, pour ne pas scintiller
  nor = normalize(mix(nor, N, smoothstep(60.0, 260.0, dist))); if (id < 18) { rough = mix(rough, max(rough, 0.75), smoothstep(40.0, 200.0, dist) * (1.0 - wet)); }
  return mat4x4<f32>(vec4<f32>(max(alb, vec3<f32>(0.0)), clamp(rough, 0.03, 1.0)), vec4<f32>(nor, metal), vec4<f32>(em, ao), mir);
}`, [common, shutters]);

/** Lumière des lampadaires : grille de 16 m autour du joueur, deux lampes par case. Renvoie l'éclairement (couleur). */
export const lampLight = wgslFn(`
fn lampLight(g: texture_2d<f32>, wp: vec3<f32>, n: vec3<f32>, org: vec2<f32>, night: f32) -> vec3<f32> {
  if (night < 0.02) { return vec3<f32>(0.0); }
  let p = (wp.xz - org) / 16.0; let b = vec2<i32>(floor(p)) - 1; var e = vec3<f32>(0.0);
  for (var i = 0; i < 9; i++) { let c = b + vec2<i32>(i % 3, i / 3); if (c.x < 0 || c.y < 0 || c.x > 127 || c.y > 127) { continue; }
    for (var j = 0; j < 2; j++) { let l = textureLoad(g, vec2<i32>(c.x * 2 + j, c.y), 0); if (l.w < 0.5) { continue; } let d = l.xyz - wp; let d2 = dot(d, d); let dh = dot(d.xz, d.xz); if (dh > 256.0) { continue; } /* 3 × 3 cases de 16 m : la portée s'annule avant le bord de la zone lue */ let L = d / sqrt(d2 + 0.01); let down = smoothstep(0.15, 0.75, L.y); let win = 1.0 - dh / 256.0; let att = win * win / (d2 + 6.0) * 1.25; let c3 = select(vec3<f32>(1.0, 0.87, 0.7) * 95.0, vec3<f32>(1.0, 0.7, 0.4) * 46.0, l.w < 1.5); e += c3 * att * down * max(dot(n, L) * 0.85 + 0.15, 0.0); } }
  let rad = dot(e, vec3<f32>(0.33)); e = e / (1.0 + rad * 0.16); e += vec3<f32>(1.0, 0.76, 0.54) * 0.042 * (0.62 + 0.38 * n.y) * exp(-max(wp.y, 0.0) / 70.0); // lueur de la ville
  return e * night;
}`);

export const skyFn = wgslFn(`
fn skyColor(dir: vec3<f32>, sun: vec3<f32>, zen: vec3<f32>, hor0: vec3<f32>, anti: vec3<f32>, glow: vec3<f32>, disc: f32) -> vec3<f32> {
  let az = dot(normalize(dir.xz + vec2<f32>(1e-5, 0.0)), normalize(sun.xz + vec2<f32>(1e-5, 0.0))); let hor = mix(anti, hor0, smoothstep(-0.75, 0.95, az)); /* horizon chaud du côté du soleil seulement */
  let y = max(dir.y, 0.0); let t = pow(1.0 - y, 3.2); var c = mix(zen, hor, t); let m = max(dot(dir, sun), 0.0);
  c += glow * (pow(m, 5.0) * 0.16 * (0.35 + t) + pow(m, 60.0) * 0.35 + pow(m, 900.0) * 1.2); c += glow * disc * smoothstep(0.99994, 0.999975, m) * 60.0;
  return c;
}`);

export const cloudFn = wgslFn(`
fn cloudLayer(tx: texture_2d<f32>, sm: sampler, dir: vec3<f32>, sun: vec3<f32>, base: vec3<f32>, lit: vec3<f32>, shade: vec3<f32>, time: f32, cover: f32, cam: vec2<f32>) -> vec3<f32> {
  if (dir.y < 0.015) { return base; }
  let p = dir.xz / (dir.y + 0.09) + cam; let w = vec2<f32>(time * 0.0011, time * 0.0004); let q = p * 0.055 + w;
  let n = textureSampleLevel(tx, sm, q, 0.0); let n2 = textureSampleLevel(tx, sm, q * 3.7 + w * 1.7, 0.0); let n3 = textureSampleLevel(tx, sm, q * 13.0, 0.0);
  let d = n.r * 0.62 + n2.g * 0.27 + n3.b * 0.11; let e = 1.0 - cover; let a = smoothstep(e, e + 0.13, d);
  let s = sun.xz / max(sun.y + 0.35, 0.3) * 0.0055; let dn = textureSampleLevel(tx, sm, q + s, 0.0).r * 0.62 + textureSampleLevel(tx, sm, (q + s) * 3.7 + w * 1.7, 0.0).g * 0.27 + n3.b * 0.11;
  let l = clamp(1.0 - (dn - e) * 3.6, 0.0, 1.0) * 0.75 + 0.25 * (1.0 - smoothstep(e, e + 0.3, d)); let rim = pow(max(dot(dir, sun), 0.0), 8.0) * (1.0 - a) * 0.8; var c = mix(shade, lit, l) * (1.0 + rim);
  let ci = smoothstep(0.52, 0.9, textureSampleLevel(tx, sm, p * vec2<f32>(0.02, 0.05) + w * 0.6 + 0.37, 0.0).g) * 0.22; var o = mix(base, lit, ci);
  let hz = smoothstep(0.015, 0.16, dir.y); return mix(o, c, a * hz);
}`);

/** Ombre des nuages au sol : même couche que le ciel, vue depuis le point éclairé dans la direction du soleil (plafond à 1 500 m). */
export const cloudShade = wgslFn(`
fn cloudShade(tx: texture_2d<f32>, sm: sampler, wp: vec3<f32>, sun: vec3<f32>, time: f32, cover: f32, night: f32) -> f32 {
  let p = sun.xz / (max(sun.y, 0.05) + 0.09) + wp.xz / 1500.0; let w = vec2<f32>(time * 0.0011, time * 0.0004); let q = p * 0.055 + w; let d = textureSampleLevel(tx, sm, q, 1.0).r * 0.62 + textureSampleLevel(tx, sm, q * 3.7 + w * 1.7, 2.0).g * 0.27 + 0.055; let e = 1.0 - cover;
  return 1.0 - 0.62 * smoothstep(e - 0.02, e + 0.16, d) * (1.0 - night);
}`);
