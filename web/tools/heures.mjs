// Même vue, le temps s'écoule : node tools/heures.mjs nom "x,n,cap,y,tangage" début fin images [réel : 1 = laisser filer le temps du jeu]
import puppeteer from 'puppeteer-core'; import path from 'node:path';
const [name, view, h0, h1, n = '6', real = ''] = process.argv.slice(2); const OUT = path.resolve(import.meta.dirname, '../../data/web/shots');
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--window-size=1600,900'], defaultViewport: { width: 1600, height: 900 } });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('[page]', String(e).slice(0, 400))); p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 600)); });
await p.goto(`${process.env.SG_URL ?? 'http://localhost:5199/'}?h=${h0}&test=1`); await p.waitForFunction('window.__sg', { timeout: 60000 }); await p.evaluate((q) => window.__sg.go(...q), view.split(',').map(Number)); await new Promise((r) => setTimeout(r, 1500)); await p.waitForFunction('window.__sg.world.settled', { timeout: 40000, polling: 300 }).catch(() => {}); await new Promise((r) => setTimeout(r, 2500));
if (real) await p.evaluate(() => { window.__sg.app.set.flow = 1; });
for (let i = 0; i < +n; i++) { const h = +h0 + ((h1 - h0) * i) / (n - 1); if (real) await p.waitForFunction((q) => window.__sg.app.set.hour >= q, { timeout: 90000, polling: 30 }, h); else { await p.evaluate((q) => window.__sg.time(q), h); await new Promise((r) => setTimeout(r, 700)); } await p.screenshot({ path: `${OUT}/${name}_${i}.jpg`, type: 'jpeg', quality: 88 }); console.log(i, (await p.evaluate(() => window.__sg.app.set.hour)).toFixed(3)); }
await b.close();
