// Version jouable : node tools/release.mjs → Builds/Web (Jouer.cmd, serveur.mjs, app/). Seuls les fichiers qui ont changé sont recopiés.
import fs from 'node:fs'; import path from 'node:path'; import { build } from 'vite';
const W = path.resolve(import.meta.dirname, '..'), OUT = path.resolve(W, '../Builds/Web'), SRC = path.resolve(W, '../data/web/public'); process.chdir(W);
fs.rmSync(path.join(OUT, 'app/assets'), { recursive: true, force: true }); await build({ logLevel: 'warn' });
let n = 0, gone = 0, size = 0; const sync = (a, b) => { fs.mkdirSync(b, { recursive: true }); const L = new Set(fs.readdirSync(a)); for (const f of fs.readdirSync(b)) if (!L.has(f)) { fs.rmSync(path.join(b, f), { recursive: true }); gone++; } for (const f of L) { const x = path.join(a, f), y = path.join(b, f), s = fs.statSync(x); if (s.isDirectory()) { sync(x, y); continue; } size += s.size; const o = fs.statSync(y, { throwIfNoEntry: false }); if (o && o.size === s.size && o.mtimeMs >= s.mtimeMs) continue; fs.copyFileSync(x, y); n++; } };
for (const d of fs.readdirSync(SRC)) if (fs.statSync(path.join(SRC, d)).isDirectory()) sync(path.join(SRC, d), path.join(OUT, 'app', d)); else fs.copyFileSync(path.join(SRC, d), path.join(OUT, 'app', d));
for (const f of fs.readdirSync(path.join(W, 'play'))) fs.copyFileSync(path.join(W, 'play', f), path.join(OUT, f));
console.log(`${OUT} : ${n} fichiers copiés, ${gone} retirés, ${Math.round(size / 1e6)} Mo de données`);
