// Peint le sol de l'île (vu de loin) et la carte de l'interface, à partir des mêmes données ouvertes.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const ROOT = path.resolve(import.meta.dirname, '../..'); const D = JSON.parse(await readFile(path.join(ROOT, 'data/web/raw/paint.json'), 'utf8')); const OUT = path.join(ROOT, 'data/web/public/world');
const X0 = -29000, X1 = 23000, Y0 = -9000, Y1 = 23000; const W = 8192, H = Math.round((W * (Y1 - Y0)) / (X1 - X0)); const k = W / (X1 - X0);
const C = { 3: '#a49e90', 4: '#a39c90', 5: '#6f8748', 6: '#66803f', 7: '#cdb98a', 8: '#6f9a45', 9: '#6d8a6a', 10: '#58aabb', 11: '#3f5a2c', 12: '#9a8466', 13: '#1f4a4f', 14: '#a39d91', 15: '#a0604c', 1: '#66676a' };
const pt = (p) => p.map(([x, y]) => `${((x - X0) * k).toFixed(1)} ${((Y1 - y) * k).toFixed(1)}`).join('L'); const path2 = (rings, f) => `<path d="${rings.map((r) => `M${pt(r)}Z`).join('')}" fill="${f}" fill-rule="evenodd"/>`;
const wrap = (s, bg) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${s}</svg>`);
const layer = async (s, bg) => sharp(wrap(s, bg), { unlimited: true }).png({ compressionLevel: 1 }).toBuffer(); const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const land = [...D.johor.map((r) => path2([r], '#5c6f43')), ...D.land.map((r) => path2([r], '#7f8a5c'))].join(''); const order = [14, 3, 5, 6, 11, 12, 1, 4, 7, 8, 9, 15, 10, 13]; const areas = D.areas.slice().sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));
const sheets = [await layer(land, '#1c454c')]; for (const c of chunk(areas, 6000)) sheets.push(await layer(c.map((a) => path2(a.p, C[a.k] ?? '#7a8a5a')).join('')));
for (const c of chunk(D.blds, 40000)) sheets.push(await layer(c.map(([kd, , p]) => path2([p], kd === 8 || kd === 1 ? '#9c6a52' : '#b3ada2')).join('')));
for (const c of chunk(D.roads, 30000)) sheets.push(await layer(c.map(([cl, w, p]) => `<path d="M${pt(p)}" fill="none" stroke="${cl <= 1 ? '#5b5c5e' : '#626365'}" stroke-width="${Math.max(0.8, w * k * 1.05).toFixed(2)}" stroke-linejoin="round"/>`).join('')));
await sharp(sheets[0]).composite(sheets.slice(1).map((input) => ({ input }))).removeAlpha().webp({ quality: 86 }).toFile(path.join(OUT, 'ground.webp')); await writeFile(path.join(OUT, 'ground.json'), JSON.stringify({ x0: X0, x1: X1, y0: Y0, y1: Y1 }));
console.log('sol peint', W, H);
