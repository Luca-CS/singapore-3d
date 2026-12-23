// Jeu à distance, côté PC : l'image du jeu part en vidéo par WebRTC (UDP, NVENC), les gestes du téléphone reviennent.
// L'interface n'est pas filmée : le téléphone la dessine lui-même (tel.js), nette, sans délai et sans consommer de débit.
const PIXELS = 1.44e6; // image du PC : autant de pixels qu'en 1600×900, au format de l'écran du téléphone
const STEPS = [8, 7, 6, 5, 4, 3].map((n) => 8 / n); // divisions de l'image envoyée quand le débit manque. En huitièmes, les côtés restent pairs : sur un côté impair, l'encodeur HEVC renonce et Chrome passe en H.264
const now = () => performance.now();

export class Flux {
  constructor(app) {
    this.app = app; this.on = false; this.debit = 12; const ui = (this.ui = app.ui); ui.root.hidden = true; ui.ready = true; window.__flux = this;
    // Ce que le jeu dit à son interface part au téléphone
    ui.tell = (html, ms) => this.say({ c: 'tell', html, ms }); ui.discovery = (f, n, t) => this.say({ c: 'lampion', f: { n: f.n, d: f.d }, n, t });
    ui.progress = (p, ready) => this.say((this.prog = { c: 'progres', p, ready })); ui.minimap = (p) => this.plan(p);
  }
  attach(E, player, sound) {
    Object.assign(this, { E, player, sound }); this.frame(this.size ?? { w: 393, h: 852, dpr: 3 }); /* avant de filmer : la fenêtre de Chrome a une hauteur impaire, et une seule image impaire suffit à perdre le HEVC */
    this.track = document.getElementById('view').captureStream(60).getVideoTracks()[0]; this.track.contentHint = 'motion'; this.tv?.sender.replaceTrack(this.track).then(() => this.limit()); /* le téléphone a pu appeler pendant le chargement */
    E.renderer.backend.device.lost.then((i) => { window.fluxJournal?.(JSON.stringify({ carte: i.reason, detail: i.message })); setTimeout(() => location.reload(), 1500); }); /* carte graphique réinitialisée : le jeu se recharge et le téléphone rappelle */
    E.grain.value = 0; /* le grain de film change à chaque image : il coûterait du débit sans survivre à la compression */
    sound.sink = (c) => { const d = c.createMediaStreamDestination(); this.voice = d.stream.getAudioTracks()[0]; this.ta?.sender.replaceTrack(this.voice); return d; };
  }

  // ── Liaison ──
  /** le téléphone appelle avec son offre ; on répond avec l'image et le son. Un nouvel appel remplace l'ancien. */
  async call({ sdp, screen, memoire }) {
    if (this.on) this.say({ c: 'remplace' }); this.hang(); const pc = (this.pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })); this.seq = -1; this.done = 0; this.late = new Map(); this.lx = this.ly = 0; this.hint = memoire; pc.ondatachannel = ({ channel: ch }) => this.channel(ch);
    pc.onconnectionstatechange = () => { if (this.pc !== pc) return; const s = pc.connectionState; clearTimeout(this.bye); if (s === 'connected') this.on = true; else if (s === 'failed' || s === 'closed') this.hang(); else if (s === 'disconnected') this.bye = setTimeout(() => this.pc === pc && this.hang(), 4000); };
    this.frame(screen); await pc.setRemoteDescription({ type: 'offer', sdp: start(sdp) }); const [tv, ta] = ['video', 'audio'].map((k) => pc.getTransceivers().find((t) => t.receiver.track.kind === k)); this.tv = tv; this.ta = ta;
    // Deux flux séparés : le téléphone ne retarde pas l'image pour l'aligner sur le son
    for (const [t, tr] of [[tv, this.track], [ta, this.voice]]) { t.direction = 'sendonly'; t.sender.setStreams(new MediaStream()); await t.sender.replaceTrack(tr ?? null); }
    this.step = 0; this.bad = this.good = 0; this.prev = null; await pc.setLocalDescription(); await this.limit(); await gathered(pc); clearInterval(this.tick); this.tick = setInterval(() => this.adapt(), 500); return pc.localDescription.sdp;
  }
  hang() { clearInterval(this.tick); clearTimeout(this.bye); this.on = false; this.orders = this.state = null; const pc = this.pc; this.pc = null; if (pc) setTimeout(() => pc.close(), 300); /* le temps de dire au revoir */ this.release(); if (this.app.state === 'ride' || this.app.state === 'photo') this.app.pauseNow(); }
  /** taille de l'image : le format exact du téléphone, sans dépasser ses propres pixels */
  frame(s) { this.size = s; if (!this.E) return; const a = s.w / s.h, px = Math.min(PIXELS, s.w * s.h * s.dpr * s.dpr), h = Math.sqrt(px / a), r = (v) => Math.max(160, Math.round(v / 16) * 16), f = [r(h * a), r(h)]; if (this.E.fixed?.join() === f.join()) return; this.E.fixed = f; this.E.resize(); }
  async limit() { const t = this.tv?.sender; if (!t) return; const p = t.getParameters(); if (!p.encodings?.length) return; Object.assign(p.encodings[0], { maxBitrate: this.debit * 1e6, maxFramerate: 60, scaleResolutionDownBy: STEPS[this.step], priority: 'high', networkPriority: 'high' }); 
    // Chrome réduirait aussi l'image de son côté, à des tailles impaires : une seule adaptation, la nôtre
    for (const d of ['maintain-framerate-and-resolution', 'maintain-framerate']) { try { p.degradationPreference = d; await t.setParameters(p); return; } catch (e) { console.warn('réglage refusé', d, e.message); } }
  }
  /** WebRTC ajuste le débit à la liaison ; ici on ajuste la taille de l'image, d'après la finesse que l'encodeur arrive à tenir (QP) */
  async adapt() {
    const pc = this.pc; if (!pc || !this.on) return; const o = {}; for (const r of (await pc.getStats()).values()) { if (r.type === 'outbound-rtp' && r.kind === 'video') Object.assign(o, { n: r.framesEncoded, qp: r.qpSum, te: r.totalEncodeTime, bytes: r.bytesSent, pk: r.packetsSent, nack: r.nackCount, pli: r.pliCount, key: r.keyFramesEncoded, w: r.frameWidth, h: r.frameHeight, enc: r.encoderImplementation, hw: r.powerEfficientEncoder }); if (r.type === 'candidate-pair' && r.nominated) Object.assign(o, { rtt: r.currentRoundTripTime, dispo: r.availableOutgoingBitrate }); if (r.type === 'remote-inbound-rtp' && r.kind === 'video') o.lost = r.packetsLost; }
    const p = this.prev; if (!p) this.prev = o; if (!p || o.n - p.n < 8) return; /* on cumule jusqu'à 8 images, même quand le jeu tourne lentement */ this.prev = o; const n = o.n - p.n; o.q = (o.qp - p.qp) / n; o.ms = ((o.te - p.te) / n) * 1000; this.last = o; 
    const low = o.q > 44 ? 2 : o.q > 37 ? 1 : 0; this.bad = low ? this.bad + low : 0; this.good = o.q < 28 ? this.good + 1 : 0; const was = this.step; if (this.bad >= 2 && this.step < STEPS.length - 1) { this.step = Math.min(STEPS.length - 1, this.step + low); this.wait = 12; } else if (this.good >= (this.wait ?? 6) && this.step > 0) { this.step--; this.wait = Math.min(60, (this.wait ?? 6) * 1.5); } if (this.step !== was) { this.bad = this.good = 0; await this.limit(); }
  }

  /** route prise par Tailscale, relevée par flux.mjs : directe, ou par un relais plus lent */
  way(r) { if (r === this.route) return; this.route = r; this.say({ c: 'route', r }); }

  // ── Échanges ──
  say(o) { if (this.orders?.readyState === 'open') this.orders.send(JSON.stringify(o)); }
  channel(ch) {
    if (ch.label === 'etat') { this.state = ch; return; }
    if (ch.label === 'gestes') { ch.binaryType = 'arraybuffer'; ch.onmessage = ({ data }) => (typeof data === 'string' ? this.inbox(JSON.parse(data)) : this.gesture(new Float32Array(data))); return; }
    this.orders = ch; ch.onopen = () => { this.texts = ''; this.seen = ''; this.edges = null; const a = this.app; this.say({ c: 'bonjour', set: { ...a.set, debit: this.debit }, found: [...a.found], riding: !!a.riding, state: a.state, mode: this.player?.mode }); if (this.prog) this.say(this.prog); if (this.route) this.say({ c: 'route', r: this.route }); if (this.hint) this.say({ c: 'tell', html: this.hint, ms: 12000 }); }; if (ch.readyState === 'open') ch.onopen(); }
  /** ordres numérotés, répétés par le téléphone jusqu'à l'accusé : exécutés une seule fois, dans l'ordre */
  inbox([n, o]) { if (n > this.done) this.late.set(n, o); for (let q; (q = this.late.get(this.done + 1)); ) { this.late.delete(++this.done); this.order(q); } if (this.state?.readyState === 'open') this.state.send(`[${this.done}]`); }
  /** état complet des pouces à chaque message : un message perdu est rattrapé par le suivant. Le regard est un cumul, pour la même raison. */
  gesture(g) { if (g[0] <= this.seq || !this.player) return; this.seq = g[0]; this.at = now(); const P = this.player, b = g[3]; P.pad.x = g[1]; P.pad.y = g[2]; P.pad.boost = !!(b & 1); for (const [k, m] of [['KeyE', 2], ['KeyQ', 4]]) b & m ? P.keys.add(k) : P.keys.delete(k); const dx = g[4] - this.lx, dy = g[5] - this.ly; this.lx = g[4]; this.ly = g[5]; if ((dx || dy) && P.active) P.mouse(dx, dy); }
  release() { const P = this.player; if (!P) return; P.pad.x = P.pad.y = 0; P.pad.boost = false; P.keys.clear(); }
  order(o) {
    const a = this.app; if (o.c === 'partir') { this.ui.map.sel = o.p; if (a.ready) a.start(); } else if (o.c === 'reprendre') a.riding && a.resume(); else if (o.c === 'pause') a.pauseNow(); else if (o.c === 'plan') a.riding && a.openMap(); else if (o.c === 'photo') a.riding && a.photo();
    else if (o.c === 'regler') { if (o.k === 'debit') { this.debit = o.v; this.limit(); } else if (o.k in a.set && o.k !== 'full') a.change(o.k, o.v); } else if (o.c === 'touche') for (const t of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(t, { code: o.code, key: o.key })); else if (o.c === 'ecran') this.frame(o); else if (o.c === 'mesures') window.fluxJournal?.(JSON.stringify({ ...o.m, route: this.route, step: this.step, pc: this.last }));
  }
  /** appelé à chaque image par la boucle du jeu */
  update() {
    const a = this.app, P = this.player; if (this.at && now() - this.at > 600) { this.at = 0; this.release(); } const k = `${a.state} ${P.mode} ${!!a.riding}`; if (k !== this.seen) { this.seen = k; this.say({ c: 'vue', state: a.state, mode: P.mode, riding: !!a.riding, set: a.set }); }
    const u = this.ui, t = [u.st, u.stSub, u.info].map((e) => e.textContent), j = t.join('|'); if (j !== this.texts) { this.texts = j; this.say({ c: 'textes', t }); }
  }
  plan(p) {
    if (this.state?.readyState === 'open' && this.state.bufferedAmount < 4000) this.state.send(JSON.stringify([p.x, p.y, p.yaw, p.alt, p.fly ? 1 : 0, Math.abs(this.player.speed ?? 0) * 3.6].map((v) => +v.toFixed(3))));
    const e = p.edges, id = `${e.length} ${e[0]?.p[0]} ${e[0]?.p[1]} ${e.at(-1)?.p[0]}`; if (id === this.edges) return; this.edges = id; const L = e.filter((q) => q.c <= 6).map((q) => [q.c, q.w, ...q.p]); for (let i = 0, first = true; i < L.length || first; i += 120, first = false) this.say({ c: 'rues', first, e: L.slice(i, i + 120) });
  }
}

/** débit de départ : sans lui, WebRTC commence à 0,3 Mb/s et met plusieurs secondes à monter */
const start = (sdp) => { const v = sdp.indexOf('m=video'); return v < 0 ? sdp : sdp.slice(0, v) + sdp.slice(v).replace(/a=fmtp:(\d+) (?!apt)([^\r\n]*)/g, 'a=fmtp:$1 $2;x-google-start-bitrate=4000'); };
/** HEVC d'abord (même finesse que H.264 pour un tiers de débit en moins), puis H.264 : les seuls formats que la carte du PC encode. L'ordre vient du téléphone, c'est lui qui appelle. */
const rank = (c) => (/H265/i.test(c.mimeType) ? (/profile-id=1/.test(c.sdpFmtpLine) ? 0 : 9) : /H264/i.test(c.mimeType) ? (/=64/.test(c.sdpFmtpLine) ? 1 : 2) : /rtx/i.test(c.mimeType) ? 3 : 9);
export const prefer = (t) => { const L = RTCRtpReceiver.getCapabilities('video').codecs.filter((c) => rank(c) < 9).sort((a, b) => rank(a) - rank(b)); if (L.length) t.setCodecPreferences?.(L); };
export const gathered = (pc, ms = 1500) => new Promise((r) => { const t = setTimeout(r, ms), f = () => pc.iceGatheringState === 'complete' && (clearTimeout(t), r()); pc.addEventListener('icegatheringstatechange', f); f(); });
