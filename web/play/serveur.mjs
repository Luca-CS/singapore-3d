// Petit serveur local de Singapour : sert le dossier « app » à cet ordinateur seulement, ouvre le jeu, s'arrête quand la fenêtre est fermée.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const ROOT = path.join(import.meta.dirname, 'app'), PORT = 5317, URL_ = `http://localhost:${PORT}/`, quiet = process.argv.includes('--sans-navigateur');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const open = () => {
  if (quiet) return; const { ProgramFiles: a, 'ProgramFiles(x86)': b, LOCALAPPDATA: c } = process.env;
  const exe = [[a, 'Google/Chrome/Application/chrome.exe'], [b, 'Google/Chrome/Application/chrome.exe'], [c, 'Google/Chrome/Application/chrome.exe'], [b, 'Microsoft/Edge/Application/msedge.exe'], [a, 'Microsoft/Edge/Application/msedge.exe']].filter(([d]) => d).map(([d, f]) => path.join(d, f)).find((f) => fs.existsSync(f));
  if (exe) spawn(exe, [`--app=${URL_}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref(); else spawn('cmd', ['/c', 'start', '', URL_], { detached: true, stdio: 'ignore' }).unref();
};
let live = 0, seen = false, bye = null; const check = () => { clearTimeout(bye); if (seen && !live && !quiet) bye = setTimeout(() => process.exit(0), 15000); };
const srv = http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, URL_).pathname); } catch { r.writeHead(400).end(); return; }
  if (p === '/__singapour') { r.end('singapour'); return; }
  if (p === '/__vivant') { r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); r.write(':ok\n\n'); live++; seen = true; check(); q.on('close', () => { live--; check(); }); return; }
  const f = path.join(ROOT, p === '/' ? 'index.html' : p); if (f !== ROOT && !f.startsWith(ROOT + path.sep)) { r.writeHead(403).end(); return; }
  fs.stat(f, (e, s) => { if (e || !s.isFile()) { r.writeHead(404).end(); return; } const tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`; const h = { ETag: tag, 'Cache-Control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }; if (q.headers['if-none-match'] === tag) { r.writeHead(304, h).end(); return; } r.writeHead(200, { ...h, 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'Content-Length': s.size }); if (q.method === 'HEAD') { r.end(); return; } fs.createReadStream(f).on('error', () => r.destroy()).pipe(r); });
});
srv.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') { const t = await fetch(`${URL_}__singapour`).then((x) => x.text()).catch(() => ''); if (t === 'singapour') { open(); console.log('Le jeu tourne deja : fenetre ouverte.'); return; } console.error(`Le port ${PORT} est pris par un autre programme.`); } else console.error(e.message); process.exitCode = 1;
});
srv.listen(PORT, '127.0.0.1', () => { if (!quiet) console.log(`Singapour : ${URL_}\nCette fenetre se ferme toute seule quand on quitte le jeu.`); open(); });
