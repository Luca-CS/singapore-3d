// Tête détaillée des passants proches : crâne sculpté, yeux en volume, chevelure ou voile qui suivent la même surface. Mètres ; x vers l'avant, visage à y = 1,49 à 1,74.
const G = (d, s) => Math.exp(-(d * d) / (2 * s * s)), clamp = (v) => Math.max(0, Math.min(1, v)), step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
// [y, centre, rayon avant, rayon arrière, rayon latéral]
const RINGS = [[1.49, 0.042, 0.016, 0.03, 0.016], [1.499, 0.036, 0.042, 0.052, 0.036], [1.52, 0.025, 0.064, 0.07, 0.05], [1.545, 0.015, 0.076, 0.08, 0.0605], [1.575, 0.008, 0.084, 0.088, 0.068], [1.61, 0.002, 0.09, 0.097, 0.0735], [1.64, 0, 0.094, 0.101, 0.0765], [1.675, -0.002, 0.091, 0.102, 0.0762], [1.705, -0.004, 0.077, 0.09, 0.0655], [1.725, -0.004, 0.051, 0.062, 0.044], [1.736, -0.004, 0.012, 0.014, 0.01]];
const Y = [1.49, 1.496, 1.504, 1.513, 1.522, 1.531, 1.538, 1.543, 1.548, 1.553, 1.559, 1.567, 1.575, 1.581, 1.587, 1.594, 1.603, 1.612, 1.621, 1.63, 1.639, 1.65, 1.663, 1.678, 1.692, 1.706, 1.718, 1.728, 1.736];
const ring = (y) => { let i = 0; while (i < RINGS.length - 2 && RINGS[i + 1][0] < y) i++; const n = RINGS.length, p = RINGS[Math.max(0, i - 1)], a = RINGS[i], b = RINGS[i + 1], q = RINGS[Math.min(n - 1, i + 2)], t = (y - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map((k) => { const v = 0.5 * (2 * a[k] + (b[k] - p[k]) * t + (2 * p[k] - 5 * a[k] + 4 * b[k] - q[k]) * t * t + (3 * a[k] - p[k] - 3 * b[k] + q[k]) * t ** 3); return k === 1 ? v : Math.max(0.004, v); }); };
const nose = [[1.572, 0], [1.578, 0.007], [1.587, 0.0185], [1.594, 0.0165], [1.612, 0.0095], [1.632, 0.004], [1.645, 0]];
const ridge = (y) => { if (y <= nose[0][0] || y >= nose.at(-1)[0]) return 0; let i = 0; while (nose[i + 1][0] < y) i++; const [a, u] = nose[i], [b, v] = nose[i + 1]; return u + (v - u) * step(a, b, y); };
/** point du crâne : a = angle depuis l'avant */
function skull(a, y, f) {
  const [cx, af, ab, b] = ring(y), c = Math.cos(a), s = Math.sin(a); let x = cx + c * (c > 0 ? af : ab), z = s * b; if (c > 0) { const k = step(0, 0.35, c), m = Math.abs(z);
    x += k * (ridge(y) * G(z, 0.0075 + 0.003 * G(y - 1.586, 0.007)) + 0.006 * G(m - 0.0115, 0.0045) * G(y - 1.585, 0.0055) - 0.0085 * G(m - 0.031, 0.013) * G(y - 1.621, 0.0105) + 0.0035 * G(m - 0.03, 0.02) * G(y - 1.642, 0.007) + 0.004 * G(m - 0.044, 0.014) * G(y - 1.597, 0.014) + 0.0052 * f * G(z, 0.017) * G(y - 1.5535, 0.0042) + 0.006 * f * G(z, 0.0145) * G(y - 1.5425, 0.0046) - 0.0035 * G(z, 0.02) * G(y - 1.531, 0.006) + 0.0055 * G(z, 0.015) * G(y - 1.511, 0.009)); }
  return [x, y, z];
}
const SEG = 32, ang = (j) => { const t = (j / SEG) * 2 - 1; return Math.PI * (0.52 * t + 0.48 * t * Math.abs(t) ** 1.2); }; // plus de segments vers le visage
/** enveloppe suivant le crâne : pos(a, y) → [x, y, z], teinte(a, y) → rvb */
function shell(m, ys, pos, tint, mat, part) {
  const n = ys.length, k = SEG; m.grow((k + 1) * n, (n - 1) * k * 6); const q = m.n, e = 2e-3;
  for (const y of ys) for (let j = 0; j <= k; j++) { const a = ang(j), p = pos(a, y), u = pos(a + e, y), v = pos(a - e, y), g = pos(a, Math.min(1.7359, y + e)), h = pos(a, Math.max(1.4901, y - e)); const A = [u[0] - v[0], u[1] - v[1], u[2] - v[2]], B = [g[0] - h[0], g[1] - h[1], g[2] - h[2]]; let N = [B[1] * A[2] - B[2] * A[1], B[2] * A[0] - B[0] * A[2], B[0] * A[1] - B[1] * A[0]]; const l = Math.hypot(...N) || 1; N = N.map((w) => w / l); if (N[0] * (p[0] - 0) + N[1] * (p[1] - 1.62) + N[2] * p[2] < 0) N = N.map((w) => -w); m.v(...p, ...N, 0, 0, tint(a, y), mat, part); }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < k; j++) { const a = q + i * (k + 1) + j, b = a + k + 1; m.tri(a, b, a + 1); m.tri(a + 1, b, b + 1); }
}
const rgb = (r, g, b) => (Math.round(255 * clamp(r)) << 16) | (Math.round(255 * clamp(g)) << 8) | Math.round(255 * clamp(b));
const HAIR = [[0, 1.697], [0.45, 1.694], [0.85, 1.678], [1.15, 1.652], [1.36, 1.614], [1.62, 1.622], [1.85, 1.606], [2.2, 1.566], [3.2, 1.546]];
const line = (T, a) => { a = Math.abs(a); let i = 0; while (i < T.length - 2 && T[i + 1][0] < a) i++; const [u, p] = T[i], [v, q] = T[i + 1]; return p + (q - p) * step(u, v, a); };
/** visage : f = 1 femme (lèvres plus pleines, sourcils fins) */
export function face(m, K, part, f, hair) {
  const lip = 1 + 0.35 * f; const W = 0xffffff;
  shell(m, Y, (a, y) => skull(a, y, lip), (a, y) => { const [, , z] = skull(a, y, lip), fr = Math.cos(a) > 0.3 ? 1 : 0, mo = fr * step(0.024, 0.017, Math.abs(z)) * Math.max(G(y - 1.5535, 0.0036), G(y - 1.543, 0.004)), eye = fr * G(Math.abs(z) - 0.031, 0.012) * G(y - 1.624, 0.008), ch = fr * G(Math.abs(z) - 0.042, 0.014) * G(y - 1.592, 0.014), nos = fr * G(Math.abs(z) - 0.0075, 0.0035) * G(y - 1.578, 0.004); const d = 1 - 0.16 * eye - 0.35 * nos - 0.2 * step(1.515, 1.492, y); return rgb(d * (1 - 0.1 * mo), d * (1 - (0.22 + 0.13 * f) * mo - 0.07 * ch), d * (1 - (0.2 + 0.09 * f) * mo - 0.07 * ch)); }, K.skin, part);
  for (const s of [1, -1]) { // yeux en volume, paupières, sourcils
    const cx = 0.0705, cy = 1.6212, cz = s * 0.0308, R = 0.0134, k = 10, P = (i, j, r) => { const u = ((i / k) * 2 - 1) * 0.98, v = ((j / 6) * 2 - 1) * (0.46 - 0.21 * u * u); return [cx + Math.cos(u) * Math.cos(v) * r, cy + Math.sin(v) * r, cz + Math.sin(u) * Math.cos(v) * r]; };
    m.grow(77, 360); const q = m.n; for (let j = 0; j <= 6; j++) for (let i = 0; i <= k; i++) { const p = P(i, j, R), n = [(p[0] - cx) / R, (p[1] - cy) / R, (p[2] - cz) / R]; m.v(...p, ...n, 0, 0, j === 6 ? 0x9a928a : 0xdcd7cf, K.fix, part); } for (let j = 0; j < 6; j++) for (let i = 0; i < k; i++) { const a = q + j * (k + 1) + i, b = a + k + 1; m.tri(a, b, a + 1); m.tri(a + 1, b, b + 1); }
    const disc = (r, d, c) => { m.grow(14, 36); const o = m.n; m.v(cx + R + d, cy, cz, 1, 0, 0, 0, 0, c, K.fix, part); for (let i = 0; i <= 12; i++) { const t = (i / 12) * 6.2832, y = Math.max(-0.0051, Math.min(0.0048, Math.sin(t) * r)), z = Math.cos(t) * r; m.v(cx + Math.sqrt(R * R - z * z - y * y) + d, cy + y, cz + z, 1, y * 30, z * 30, 0, 0, c, K.fix, part); } for (let i = 1; i <= 12; i++) m.tri(o, o + i + 1, o + i); }; disc(0.0063, 0.0004, 0x3b2415); disc(0.0031, 0.0007, 0x070505); { const q = [cx + R + 0.0011, cy + 0.0022, cz + 0.0018]; m.quad([q[0], q[1] - 0.0008, q[2] + 0.0008, q[0], q[1] - 0.0008, q[2] - 0.0008, q[0], q[1] + 0.0008, q[2] - 0.0008, q[0], q[1] + 0.0008, q[2] + 0.0008], [1, 0, 0], [0, 0, 1, 1], 0xffffff, K.fix, part); }
    const lid = (v, w, c, mat, r) => m.tube(Array.from({ length: 7 }, (_, i) => { const u = ((i / 6) * 2 - 1) * 0.98, z = v * (0.46 - 0.21 * u * u); return [cx + Math.cos(u) * Math.cos(z) * r, cy + Math.sin(z) * r, cz + Math.sin(u) * Math.cos(z) * r]; }), w, 5, c, mat, part); lid(1.02, 0.0013, 0x1a1210, K.fix, R + 0.0002); lid(1.45, 0.0021, rgb(0.86, 0.82, 0.8), K.skin, R - 0.0004); lid(-1.15, 0.0013, rgb(0.88, 0.8, 0.77), K.skin, R);
    m.tube([0.014, 0.024, 0.035, 0.045].map((z, i) => { const y = [1.6425, 1.6462, 1.647, 1.6425][i], a = Math.asin(Math.min(0.95, z / 0.0765)) * s, p = skull(a, y, lip); return [p[0] + 0.0004, y, z * s]; }), f ? 0.0014 : 0.0023, 5, hair, K.fix, part);
  }
  m.tube([-0.02, -0.01, 0, 0.01, 0.02].map((z) => { const p = skull(Math.asin(z / 0.062), 1.548, lip); return [p[0] + 0.0004, 1.548 + z * z * 5, z]; }), 0.0011, 5, 0x5a2a26, K.fix, part); void W;
}
/** chevelure courte ou base d'une longue ; vol : épaisseur en mètres */
export function scalp(m, col, mat, part, vol) {
  const ys = [1.538, 1.55, 1.562, 1.575, 1.59, 1.603, 1.614, 1.624, 1.636, 1.648, 1.66, 1.67, 1.68, 1.689, 1.697, 1.705, 1.713, 1.721, 1.729, 1.7359];
  shell(m, ys, (a, y) => { const p = skull(a, y, 1), t = step(-0.003, 0.02, y - line(HAIR, a)), h = t * (vol + 0.0018 * Math.sin(a * 23 + y * 90) + 0.0012 * Math.sin(a * 41)) - (1 - t) * 0.006, d = [p[0] + 0.003, p[1] - 1.63, p[2]], l = Math.hypot(...d) || 1; return [p[0] + (d[0] / l) * h, p[1] + (d[1] / l) * h, p[2] + (d[2] / l) * h]; },
    (a, y) => { const g = 0.82 + 0.18 * Math.sin(a * 37 + Math.sin(y * 70) * 0.8) * Math.sin(a * 13 + 1); return rgb(((col >> 16) / 255) * g, (((col >> 8) & 255) / 255) * g, ((col & 255) / 255) * g); }, mat, part);
}
/** voile : ouvert sur l'ovale du visage */
export function veil(m, mat, part) {
  shell(m, Y, (a, y) => { const p = skull(a, y, 0), o = Math.cos(a) > 0 ? Math.hypot(p[2] / 0.056, (y - 1.598) / 0.092) : 2, t = step(0.94, 1.12, o), h = t * (0.0135 + 0.0015 * Math.sin(a * 9 + y * 60)) - (1 - t) * 0.012, d = [p[0], p[1] - 1.61, p[2]], l = Math.hypot(...d) || 1; return [p[0] + (d[0] / l) * h, p[1] + (d[1] / l) * h, p[2] + (d[2] / l) * h]; }, (a, y) => { const g = 0.93 + 0.07 * Math.sin(a * 11 + y * 50); return rgb(g, g, g); }, mat, part);
  m.tube(Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * 6.2832, z = Math.cos(t) * 0.0585, y = 1.598 + Math.sin(t) * 0.096, [cx, af, , b] = ring(Math.max(1.492, Math.min(1.72, y))); return [cx + af * Math.sqrt(Math.max(0.05, 1 - (z / b) ** 2)) + 0.007, y, z]; }), 0.0065, 6, 0xf4f4f4, mat, part);
}
/** casque de vélo : coque lisse à nervures, bord net, sangle */
export function helmet(m, col, mat, part) {
  const ys = [1.655, 1.66, 1.668, 1.678, 1.69, 1.7, 1.71, 1.719, 1.727, 1.7355]; shell(m, ys, (a, y) => { const p = skull(a, y, 0), v = Math.abs(Math.sin(p[2] * 95)) ** 6, h = 0.024 - 0.006 * v + 0.004 * Math.cos(a), d = [p[0] * 1.15, Math.max(0.004, p[1] - 1.655) * 1.4, p[2]], l = Math.hypot(...d) || 1; return [p[0] + (d[0] / l) * h, p[1] + (d[1] / l) * h + 0.004 * Math.cos(a), p[2] + (d[2] / l) * h]; }, (a, y) => { const v = Math.abs(Math.sin(skull(a, y, 0)[2] * 95)) ** 6, g = y < 1.659 ? 0.3 : 1 - 0.6 * v; return rgb(((col >> 16) / 255) * g, (((col >> 8) & 255) / 255) * g, ((col & 255) / 255) * g); }, mat, part);
  for (const s of [1, -1]) m.tube([[0.03, 1.665, s * 0.083], [0.022, 1.6, s * 0.078], [0.03, 1.53, s * 0.06], [0.045, 1.494, s * 0.02], [0.046, 1.49, 0]], 0.0035, 5, 0x1a1b1d, 0, part);
}
