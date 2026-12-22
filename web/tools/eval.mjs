// node tools/eval.mjs "x,n,cap,y,tangage" heure fichier.js : exécute une fonction dans la page après stabilisation
import puppeteer from 'puppeteer-core'; import { readFile } from 'node:fs/promises';
const [view, hour, file, extra = ''] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 300000, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--window-size=1600,900', '--disable-gpu-vsync', '--disable-frame-rate-limit'], defaultViewport: { width: 1600, height: 900 } });
const p = await b.newPage(); p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 900)); }); p.on('pageerror', (e) => console.log('[page]', String(e).slice(0, 500)));
await p.goto(`${process.env.SG_URL ?? "http://localhost:5199/"}?h=${hour}&test=1${extra}`); await p.waitForFunction('window.__sg', { timeout: 60000 }); await p.evaluate((q) => window.__sg.go(...q), view.split(',').map(Number)); await new Promise((r) => setTimeout(r, 1500)); await p.waitForFunction('window.__sg.world.settled', { timeout: 40000, polling: 300 }).catch(() => {}); await new Promise((r) => setTimeout(r, 500));
console.log(JSON.stringify(await p.evaluate(`(async()=>{${await readFile(file, 'utf8')}})()`), null, 1)); await b.close();
