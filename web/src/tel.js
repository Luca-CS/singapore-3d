// Jeu à distance, côté téléphone : affiche la vidéo du PC, dessine l'interface sur place et renvoie les gestes.
// Même plan, mêmes menus et mêmes manches que le jeu (ui.js, touch.js) : ici « app » et « player » sont des télécommandes.
import { UI } from './ui.js';
import { Touch } from './touch.js';
import { gathered, prefer } from './flux.js';

const $ = (id) => document.getElementById(id), video = $('view'), son = $('son'); const base = new URL('./', document.baseURI).href; const now = () => performance.now();
const player = { keys: new Set(), pad: { x: 0, y: 0, boost: false }, mode: 'bike', look: [0, 0], mouse(dx, dy) { this.look[0] += dx; this.look[1] += dy; } };
let back = false; // la liaison a lâché en roulant : on repart dès qu'elle revient
let pc = null, orders = null, moves = null, here = null, edges = [], retry = 0, tries = 0;
/** un ordre part tout de suite, puis se répète jusqu'à l'accusé de réception du PC : sur le canal fiable de WebRTC, un paquet perdu attendrait une demi-seconde */
let num = 0, todo = []; const push = (q) => { q.t = now(); moves.send(q.s); }; const send = (o) => { if (moves?.readyState !== 'open' || orders?.readyState !== 'open') return false; const q = { n: ++num, s: JSON.stringify([num, o]) }; todo.push(q); push(q); return true; };
const app = {
  set: { hour: 16.2, flow: 0, weather: 'clear', view: 'first', quality: 'high', dyn: 1, haze: 1, fov: 72, sens: 1, vol: 0.7, traffic: 1, fps: 0, debit: 12 }, found: new Set(), state: 'title', places: [], finds: [], areas: [], riding: false,
  start() { const p = ui.map.sel; if (!p || !send({ c: 'partir', p })) return; hear(); ui.veil.textContent = p.n; view('load'); },
  resume() { hear(); if (send({ c: 'reprendre' })) view('ride'); }, pauseNow() { if (send({ c: 'pause' })) view('pause'); }, openMap() { if (send({ c: 'plan' })) view('map'); }, photo() { if (send({ c: 'photo' })) view('photo'); },
  change(k, v) { app.set[k] = v; send({ c: 'regler', k, v }); if (k === 'fps') ui.fps.hidden = !v; if (k === 'vol') son.volume = 1; },
  playerPos: () => (app.riding && here ? { x: here[0], y: here[1], yaw: here[2] } : null), distTo: (f) => (here ? Math.hypot(f.x - here[0], f.y - here[1]) : 0),
  onPick: (p) => { ui.picked(p); ui.back.hidden = !app.riding; },
};
const ui = (app.ui = new UI(app)); const touch = new Touch(app, player); ui.ready = true;
/** le son ne démarre qu'après un toucher, règle des navigateurs */
let awake = null; const hear = () => { navigator.wakeLock?.request('screen').then((l) => { awake?.release(); awake = l; }).catch(() => {}); son.muted = false; son.play().catch(() => {}); video.play().catch(() => {}); };

/** montre l'écran qui correspond à l'état du jeu */
function view(s) {
  const was = app.state; app.state = s; ui.mapBox.hidden = s !== 'title' && s !== 'map'; ui.pause.hidden = s !== 'pause'; ui.hud.classList.toggle('off', s !== 'ride'); ui.brand.hidden = app.riding; ui.back.hidden = !app.riding; ui.veil.classList.toggle('on', s === 'load'); if (ui.go.disabled === false) ui.goT.textContent = app.riding ? 'Partir d\'ici' : 'Rouler d\'ici';
  if (s === 'pause' && was !== 'pause') ui.show('set'); if (s === 'map' && was !== 'map') { if (here) { ui.map.x = here[0]; ui.map.y = here[1]; ui.map.z = Math.max(ui.map.z, 0.08); } ui.map.draw(); }
}
function hello(o) {
  if (o.c === 'bonjour') { tries = 0; Object.assign(app.set, o.set); app.found = new Set(o.found); app.riding = o.riding; player.mode = o.mode ?? 'bike'; ui.fps.hidden = !app.set.fps; view(o.state); if (back && o.state === 'pause') app.resume(); back = false; }
  else if (o.c === 'vue') { Object.assign(app.set, o.set); app.riding = o.riding; player.mode = o.mode; view(o.state); } else if (o.c === 'textes') [ui.st.textContent, ui.stSub.textContent, ui.info.textContent] = o.t;
  else if (o.c === 'rues') { const L = o.e.map(([c, w, ...p]) => ({ c, w, p })); edges = o.first ? L : edges.concat(L); } else if (o.c === 'progres') { ui.progress(o.p, o.ready); if (o.ready && app.riding) ui.goT.textContent = 'Partir d\'ici'; } else if (o.c === 'tell') ui.tell(o.html, o.ms); else if (o.c === 'route') { app.route = o.r; if (/relais/.test(o.r)) ui.tell('Tailscale passe par un relais : gestes plus lents et image moins fine. Cela se règle souvent seul en moins d\'une minute.', 9000); } else if (o.c === 'remplace') { const me = pc; pc = null; me?.close(); clearTimeout(retry); back = false; lost('Un autre appareil joue. Touchez l\'écran pour reprendre ici.'); addEventListener('pointerdown', () => { tries = 0; call(); }, { once: true }); } else if (o.c === 'lampion') { app.found.add(o.f.n); ui.discovery(o.f, o.n, o.t); }
}

// ── Liaison ──
const metrics = () => ({ w: innerWidth, h: innerHeight, dpr: Math.min(3, devicePixelRatio || 1) });
const lost = (t) => { ui.veil.textContent = t; ui.veil.classList.add('on'); };
async function call() {
  clearTimeout(retry); pc?.close(); const me = (pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })); prefer(me.addTransceiver('video', { direction: 'recvonly' })); me.addTransceiver('audio', { direction: 'recvonly' });
  me.ontrack = ({ track, receiver }) => { try { receiver.jitterBufferTarget = track.kind === 'video' ? 0 : 40; } catch { /* réglage absent de ce navigateur */ } const el = track.kind === 'video' ? video : son; el.srcObject = new MediaStream([track]); el.play().catch(() => {}); };
  orders = me.createDataChannel('ordres'); orders.onmessage = ({ data }) => hello(JSON.parse(data)); moves = me.createDataChannel('gestes', { ordered: false, maxRetransmits: 0 }); const st = me.createDataChannel('etat', { ordered: false, maxRetransmits: 0 }); st.onmessage = ({ data }) => { const s = JSON.parse(data); if (s.length > 1) state(s); else todo = todo.filter((q) => q.n > s[0]); }; seq = num = 0; todo = []; player.look = [0, 0]; prev = null;
  me.onconnectionstatechange = () => { if (me !== pc) return; if (me.connectionState === 'failed') again('Liaison perdue, nouvel essai'); else if (me.connectionState === 'disconnected') { lost('La liaison faiblit'); retry = setTimeout(() => again('Liaison perdue, nouvel essai'), 4000); } else if (me.connectionState === 'connected') { clearTimeout(retry); if (app.state !== 'load') ui.veil.classList.remove('on'); } };
  try {
    await me.setLocalDescription(); await gathered(me); const r = await fetch(`${base}__flux/appel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sdp: me.localDescription.sdp, screen: metrics() }) }); if (!r.ok) throw new Error((await r.text()).slice(0, 200)); await me.setRemoteDescription({ type: 'answer', sdp: await r.text() }); retry = setTimeout(() => me === pc && me.connectionState !== 'connected' && again('Le PC ne répond pas en vidéo, nouvel essai'), 9000);
  } catch (e) { if (me === pc) again(/^PC/.test(e.message) ? e.message : 'Le PC ne répond pas, nouvel essai'); }
}
const again = (t) => { back ||= app.state === 'ride' && !document.hidden; lost(t); clearTimeout(retry); retry = setTimeout(call, Math.min(5000, 400 * 2 ** tries++)); };
addEventListener('visibilitychange', () => { if (!document.hidden && pc && pc.connectionState !== 'connected') { tries = 0; call(); } }); addEventListener('pagehide', () => pc?.close()); addEventListener('pageshow', (e) => { if (e.persisted) call(); });
let sized = 0; addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => send({ c: 'ecran', ...metrics() }), 250); });

// ── Gestes et affichage ──
let seq = 0, was = '', sent = 0, drawn = null;
const state = (s) => { here = s; ui.kmh.textContent = Math.round(s[5]); };
document.addEventListener('keydown', (e) => { if (!e.isTrusted && /^Key[FVBP]$/.test(e.code)) send({ c: 'touche', code: e.code, key: e.key }); }); // boutons Voler, Vue, Dring et Photo de touch.js
const loop = () => {
  requestAnimationFrame(loop); touch.update(); for (const q of todo) if (now() - q.t > 70 && moves.readyState === 'open') push(q); const p = player.pad, k = player.keys, bits = (p.boost ? 1 : 0) | (k.has('KeyE') ? 2 : 0) | (k.has('KeyQ') ? 4 : 0), g = [p.x, p.y, bits, ...player.look], id = g.join(), t = now();
  if (moves?.readyState === 'open' && (app.state === 'ride' || app.state === 'photo') && (id !== was || t - sent > 80)) { moves.send(new Float32Array([++seq, ...g])); was = id; sent = t; }
  if (here && here !== drawn && app.state === 'ride' && ui.map.img && app.mapInfo) { drawn = here; ui.minimap({ x: here[0], y: here[1], yaw: here[2], alt: here[3], fly: !!here[4], edges }, ui.map.img, app.mapInfo); }
};
requestAnimationFrame(loop);

// ── Mesures : affichées si on les demande, et notées sur le PC pour régler le flux ──
let prev = null, gaps = [], lastF = 0; const seen = (t) => { if (lastF) gaps.push(t - lastF); lastF = t; video.requestVideoFrameCallback(seen); }; video.requestVideoFrameCallback?.(seen);
setInterval(async () => {
  if (pc?.connectionState !== 'connected') return; const o = { t: now() }; let codec = ''; const S = await pc.getStats(); for (const r of S.values()) { if (r.type === 'inbound-rtp' && r.kind === 'video') { codec = S.get(r.codecId)?.mimeType?.slice(6) ?? ''; Object.assign(o, { n: r.framesDecoded, b: r.bytesReceived, pk: r.packetsReceived, lost: r.packetsLost, jb: r.jitterBufferDelay, je: r.jitterBufferEmittedCount, dec: r.totalDecodeTime, gel: r.freezeCount, drop: r.framesDropped, w: r.frameWidth, h: r.frameHeight }); } if (r.type === 'candidate-pair' && r.nominated) o.rtt = r.currentRoundTripTime; }
  const p = prev; prev = o; if (!p || o.n === undefined) return; const s = (o.t - p.t) / 1000, n = o.n - p.n, G = gaps.sort((a, b) => a - b); gaps = []; const r1 = (v) => (Number.isFinite(v) ? +v.toFixed(1) : null);
  const m = { ips: r1(n / s), mbps: +(((o.b - p.b) * 8) / s / 1e6).toFixed(2), rtt: r1(o.rtt * 1000), perte: r1((100 * (o.lost - p.lost)) / Math.max(1, o.pk - p.pk + o.lost - p.lost)), tampon: r1(((o.jb - p.jb) / Math.max(1, o.je - p.je)) * 1000), decode: r1(((o.dec - p.dec) / Math.max(1, n)) * 1000), pire: r1(G.at(-1)), gel: o.gel - p.gel, saute: o.drop - p.drop, w: o.w, h: o.h, codec, etat: app.state }; app.mesures = m; send({ c: 'mesures', m });
  if (app.set.fps) ui.fps.textContent = `${Math.round(m.ips)} images/s, pire ${Math.round(m.pire ?? 0)} ms\n${m.mbps} Mb/s ${codec}\n${m.w}×${m.h}\naller-retour ${Math.round(m.rtt ?? 0)} ms, pertes ${m.perte} %${app.route ? `\nliaison ${app.route}` : ''}\nattente ${Math.round((m.tampon ?? 0) + (m.decode ?? 0))} ms`;
}, 1000);

const json = async (f) => (await fetch(`${base}world/${f}.json`)).json(); Promise.all(['places', 'finds', 'areas', 'ground'].map(json)).then(([a, b, c, d]) => { app.places = a; app.finds = b; app.areas = c; app.mapInfo = d; ui.map.draw(); ui.map.pick(a[0]); });
fetch(`${base}world/ground.webp`).then((r) => r.blob()).then((b) => createImageBitmap(b, { resizeWidth: 4096, resizeQuality: 'medium' })).then((i) => { ui.map.img = i; ui.map.draw(); });
window.__tel = { app, ui, player, send, get pc() { return pc; }, get here() { return here; } }; ui.progress(0, false); lost('Appel du PC'); call();
