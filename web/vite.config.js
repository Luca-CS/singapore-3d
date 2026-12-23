import { defineConfig } from 'vite';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
const DATA = path.resolve(import.meta.dirname, '../data/web/public'), SHOTS = path.resolve(import.meta.dirname, '../data/web/shots');
export default defineConfig(({ command }) => ({
  base: './', publicDir: command === 'serve' ? DATA : false, build: { outDir: '../Builds/Web/app', emptyOutDir: false, target: 'esnext', chunkSizeWarningLimit: 3000, rolldownOptions: { input: ['index.html', 'tel.html'] } }, worker: { format: 'es' }, server: { port: 5199, strictPort: true, watch: { ignored: ['**/data/web/**', '**/Builds/**'] } },
  plugins: [{ name: 'captures', configureServer(s) { /* 22 000 cellules : Vite les sert 50 fois plus lentement que le disque */ s.middlewares.use('/world', (q, r, next) => { const n = path.basename(new URL(q.url, 'http://x').pathname); createReadStream(path.join(DATA, 'world', n)).on('open', function () { r.writeHead(200, { 'Content-Type': n.endsWith('.json') ? 'application/json' : n.endsWith('.webp') ? 'image/webp' : 'application/octet-stream', 'Cache-Control': 'no-cache' }); this.pipe(r); }).on('error', () => next()); }); s.middlewares.use('/__shot', (q, r) => { const n = new URL(q.url, 'http://x').searchParams.get('n').replace(/[^\w-]/g, ''); q.pipe(createWriteStream(path.join(SHOTS, `${n}.jpg`))).on('finish', () => r.end('ok')); }); } }],
}));
