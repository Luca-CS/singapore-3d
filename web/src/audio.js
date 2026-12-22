// Sons entièrement synthétisés : ville, vent, roue libre, oiseaux, grillons, pluie, sonnette, lampion.
export class Sound {
  constructor() { this.vol = 0.7; this.on = false; }
  start() {
    if (this.on) { this.ctx.resume(); return; } const c = (this.ctx = new AudioContext()); this.on = true; this.out = c.createGain(); this.out.gain.value = this.vol; const comp = c.createDynamicsCompressor(); this.out.connect(comp); comp.connect(c.destination);
    const len = c.sampleRate * 4, b = (this.noise = c.createBuffer(1, len, c.sampleRate)), d = b.getChannelData(0); let l = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; l = l * 0.97 + w * 0.03; d[i] = w * 0.35 + l * 3; }
    const bed = (type, f, q, g) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = Math.random(); const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = g; s.connect(fl); fl.connect(gn); gn.connect(this.out); s.start(0, Math.random() * 3); return { f: fl.frequency, g: gn.gain }; };
    this.city = bed('lowpass', 260, 0.4, 0); this.wind = bed('bandpass', 500, 0.5, 0); this.tyre = bed('bandpass', 1700, 0.8, 0); this.rain = bed('highpass', 1600, 0.3, 0); this.leaves = bed('bandpass', 3200, 0.6, 0); this.cars = bed('lowpass', 420, 0.7, 0); this.next = 0; this.tick = 0;
  }
  set volume(v) { this.vol = v; if (this.on) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }
  tone(f0, f1, t, g, type = 'sine', at = 0, pan = 0) { const c = this.ctx, o = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(), T = c.currentTime + at; o.type = type; o.frequency.setValueAtTime(f0, T); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), T + t); a.gain.setValueAtTime(0.0001, T); a.gain.exponentialRampToValueAtTime(g, T + Math.min(0.02, t * 0.2)); a.gain.exponentialRampToValueAtTime(0.0001, T + t); p.pan.value = pan; o.connect(a); a.connect(p); p.connect(this.out); o.start(T); o.stop(T + t + 0.05); }
  bell() { if (!this.on) return; for (const [d, k] of [[0, 1], [0.13, 0.8]]) { this.tone(2350, 2340, 0.9, 0.09 * k, 'sine', d); this.tone(3990, 3985, 0.5, 0.04 * k, 'sine', d); this.tone(6120, 6110, 0.25, 0.02 * k, 'sine', d); } }
  found() { if (!this.on) return; [587, 740, 880, 1175, 1480].forEach((f, i) => { this.tone(f, f, 1.1, 0.07, 'triangle', i * 0.09); this.tone(f * 2.76, f * 2.76, 0.4, 0.015, 'sine', i * 0.09); }); }
  thump() { if (this.on) { this.tone(120, 45, 0.12, 0.25); this.tone(900, 300, 0.04, 0.05, 'square'); } }
  update(dt, s) {
    if (!this.on) return; const t = this.ctx.currentTime, k = (p, v) => p.setTargetAtTime(v, t, 0.25); const sp = Math.abs(s.speed); k(this.city.g, (0.1 + 0.1 * s.urban) * (1 - Math.min(0.8, s.alt / 400))); k(this.wind.g, Math.min(0.2, sp * sp * 0.0011 + s.alt * 0.0003)); k(this.wind.f, 380 + sp * 34); k(this.tyre.g, s.fly ? 0 : Math.min(0.06, sp * 0.0055)); k(this.rain.g, s.rain * 0.16); k(this.leaves.g, 0.012 * (1 - s.urban * 0.5)); k(this.cars.g, Math.min(0.32, s.near * 0.16)); k(this.cars.f, 240 + s.near * 200);
    if (!s.fly && sp > 1.2 && !s.pedal) { this.tick += sp * dt * 5.2; if (this.tick > 1) { this.tick %= 1; this.tone(3400, 2600, 0.012, 0.012, 'square'); } }
    if (t > this.next && s.alt < 120) { this.next = t + 0.6 + Math.random() * 3.2; const pan = Math.random() * 1.6 - 0.8; if (s.night > 0.4) { const f = 4100 + Math.random() * 900; for (let i = 0; i < 7; i++) this.tone(f, f * 0.99, 0.035, 0.006, 'sine', i * 0.055, pan); } else if (s.rain < 0.4) { const r = Math.random(); if (r < 0.1) for (let i = 0; i < 4; i++) this.tone(720 + i * 60, 1350 + i * 90, 0.3, 0.02, 'sine', i * 0.62, pan); else { const f = 2300 + Math.random() * 2200, n = 2 + Math.floor(Math.random() * 5); for (let i = 0; i < n; i++) this.tone(f * (0.9 + Math.random() * 0.3), f * (0.8 + Math.random() * 0.5), 0.07 + Math.random() * 0.07, 0.012, 'sine', i * (0.09 + Math.random() * 0.05), pan); } } }
  }
}
