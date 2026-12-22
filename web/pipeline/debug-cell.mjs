// Plan de contrôle : dessine des cellules en PNG. node debug-cell.mjs cx0 cy0 nx ny sortie.png
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { decodePack } from '../src/pack.js';
const [cx0, cy0, nx, ny, out] = process.argv.slice(2).map((v, i) => (i < 4 ? +v : v));
const C = ['#4a4d52', '#5a5c60', '#c9bfae', '#d8d2c4', '#cfc6b8', '#8fb36a', '#79a65a', '#e8d9a8', '#6fae5e', '#a65a4a', '#5cc8e0', '#4f7f48', '#b09a78', '#4f8fb5', '#bdb7ac', '#b0553f'];
const K = ['#aaa', '#e0915a', '#d9d9f0', '#c8b8e0', '#88b8d8', '#b8b8c8', '#e0c060', '#fff', '#d09090', '#999', '#777', '#f0e060', '#ddd', '#90b0a0', '#c0a080'];
let s = ''; const px = 4;
for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
  const f = await readFile(new URL(`../../data/web/public/world/c_${cx0 + i}_${cy0 + j}.bin`, import.meta.url)).catch(() => null); if (!f) continue;
  const c = decodePack(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); const ox = (i + 0.5) * 256, oy = (ny - j - 0.5) * 256; const q = (x, y) => `${((ox + x / 100) * px).toFixed(1)},${((oy - y / 100) * px).toFixed(1)}`;
  for (let t = 0; t < c.idx.length; t += 3) { const [a, b, d] = [c.idx[t], c.idx[t + 1], c.idx[t + 2]]; const col = C[c.ly[a]]; s += `<path d="M${q(c.xy[a * 2], c.xy[a * 2 + 1])}L${q(c.xy[b * 2], c.xy[b * 2 + 1])}L${q(c.xy[d * 2], c.xy[d * 2 + 1])}Z" fill="${col}" stroke="${col}" stroke-width=".6"/>`; }
  for (let m = 0; m < c.mt.length; m++) { const k = m * 8; s += `<path d="M${[0, 2, 4, 6].map((o) => q(c.mk[k + o], c.mk[k + o + 1])).join('L')}Z" fill="#fff"/>`; }
  let o = 0; for (let l = 0; l < c.lc.length; l++) { const pts = []; for (let v = 0; v < c.lc[l]; v++, o += 2) pts.push(q(c.ln[o], c.ln[o + 1])); s += `<path d="M${pts.join('L')}" fill="none" stroke="${['#222', '#00f', '#fc0'][c.lk[l]]}" stroke-width="1"/>`; }
  for (const b of c.meta.blds) { const p = []; for (let v = 0; v < b[11].length; v += 2) p.push(q(b[11][v], b[11][v + 1])); s += `<path d="M${p.join('L')}Z" fill="${K[b[1]]}" stroke="#333" stroke-width="1" opacity=".85"/>`; const n = b[11].length / 2; for (let e = 0; e < Math.min(30, n); e++) if (b[10] & (1 << e)) s += `<path d="M${p[e]}L${p[(e + 1) % n]}" stroke="#f0f" stroke-width="3"/>`; }
  for (let t = 0; t < c.tr.length; t += 4) { const [x, y] = q(c.tr[t], c.tr[t + 1]).split(','); s += `<circle cx="${x}" cy="${y}" r="${c.tr[t + 2] * 1.1}" fill="#1a6a2a" opacity=".35"/>`; }
  for (let t = 0; t < c.pr.length; t += 5) { const [x, y] = q(c.pr[t + 1], c.pr[t + 2]).split(','); s += `<circle cx="${x}" cy="${y}" r="4" fill="${['#ff0', '#f00', '#0ff', '#a0f', '#0f0', '#f80', '#fff', '#088', '#ff8'][c.pr[t]]}"/>`; }
  for (let t = 0; t < c.pk.length; t += 4) { const [x, y] = q(c.pk[t], c.pk[t + 1]).split(','); s += `<rect x="-9" y="-3.6" width="18" height="7.2" fill="#c33" transform="translate(${x} ${y}) rotate(${(-c.pk[t + 2] / 1000) * 57.3})"/>`; }
  for (const e of c.meta.edges) if (e.h) { const p = []; for (let v = 0; v < e.p.length; v += 2) p.push(q((e.p[v] / 10 - (cx0 + i + 0.5) * 256) * 100, (e.p[v + 1] / 10 - (cy0 + j + 0.5) * 256) * 100)); s += `<path d="M${p.join('L')}" fill="none" stroke="#f0a" stroke-width="${e.w * px}" opacity=".3"/>`; }
}
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${nx * 256 * px}" height="${ny * 256 * px}"><rect width="100%" height="100%" fill="#f0f"/>${s}</svg>`), { unlimited: true }).png().toFile(out);
