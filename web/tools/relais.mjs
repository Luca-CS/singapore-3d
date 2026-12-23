// Liaison mobile simulée : relais UDP entre le téléphone d'essai et le PC. Débit, délai, gigue, pertes et file d'attente réglables en cours de route.
// Tourne dans son propre fil, en boucle serrée : les minuteries de Windows (15 ms) fausseraient les délais.
import dgram from 'node:dgram'; import { Worker, isMainThread, parentPort } from 'node:worker_threads';
if (!isMainThread) {
  const phone = dgram.createSocket('udp4'), pc = dgram.createSocket('udp4'); let to = null, from = null, L = { mbps: 1e3, delay: 0, jitter: 0, loss: 0, queue: 300 }; const Q = []; let link = 0, last = 0; const now = () => performance.now(); const S = { down: 0, up: 0, lost: 0, full: 0, bytes: 0 };
  /* descente : une file unique qui se vide au débit imposé, comme l'antenne ; ce qui dépasse la file est perdu */
  pc.on('message', (m) => { const t = now(); S.down++; if (Math.random() * 100 < L.loss) { S.lost++; return; } const start = Math.max(t, link); if (start - t > L.queue) { S.full++; return; } link = start + ((m.length + 28) * 8) / (L.mbps * 1e3); last = Math.max(last, link + L.delay / 2 + Math.random() * L.jitter); S.bytes += m.length + 28; Q.push([last, m, phone, () => from]); });
  phone.on('message', (m, r) => { from = r; S.up++; if (Math.random() * 100 < L.loss) return; Q.push([now() + L.delay / 2 + Math.random() * L.jitter * 0.3, m, pc, () => to]); });
  phone.bind(0, '0.0.0.0', () => pc.bind(0, '0.0.0.0', () => parentPort.postMessage({ port: phone.address().port }))); parentPort.on('message', (m) => { if (m.to) to = m.to; if (m.link) { L = { ...L, ...m.link }; link = 0; } if (m.stats) { parentPort.postMessage({ stats: { ...S } }); for (const k in S) S[k] = 0; } });
  const turn = () => { const t = now(); for (let i = 0; i < Q.length; i++) if (Q[i][0] <= t) { const [, m, s, d] = Q.splice(i--, 1)[0], a = d(); if (a) s.send(m, a.port, a.address); } setImmediate(turn); }; turn();
}
export const relais = async () => { const w = new Worker(new URL(import.meta.url)); const next = (k) => new Promise((r) => { const f = (m) => { if (k in m) { w.off('message', f); r(m[k]); } }; w.on('message', f); }); const port = await next('port'); return { port, vers: (address, p) => w.postMessage({ to: { address, port: p } }), liaison: (link) => w.postMessage({ link }), stats: () => { const r = next('stats'); w.postMessage({ stats: 1 }); return r; }, fin: () => w.terminate() }; };
