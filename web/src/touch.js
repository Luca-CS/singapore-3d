// Commandes tactiles : pouce gauche pour rouler et tourner, pouce droit pour regarder, quelques boutons.
import { TOUCH } from './shared.js';

const el = (c, t, p) => { const e = document.createElement(c === 'tb' ? 'button' : 'div'); e.className = c; if (t) e.textContent = t; p?.append(e); return e; };
const key = (code, k) => document.dispatchEvent(new KeyboardEvent('keydown', { code, key: k }));

export class Touch {
  constructor(app, player) {
    if (!TOUCH) return; document.documentElement.classList.add('touch'); this.app = app; this.player = player; const r = (this.el = el('tc', '', null)); r.hidden = true; document.getElementById('ui').prepend(r);
    const L = el('tl', '', r), R = el('tr', '', r); this.stick = el('stick', '', r); this.nub = el('nub', '', this.stick); const B = el('tbs', '', r);
    const btn = (t, name, f) => { const b = el('tb', t, B); b.setAttribute('aria-label', name); b.addEventListener('click', f); b.addEventListener('touchend', (e) => { e.preventDefault(); const t = e.changedTouches[0], q = b.getBoundingClientRect(); if (t.clientX > q.left - 12 && t.clientX < q.right + 12 && t.clientY > q.top - 12 && t.clientY < q.bottom + 12) f(); }); return b; }; /* au lever du doigt : le clic du navigateur se perd juste après un glissement */
    this.pause = btn('❚❚', 'Pause', () => app.pauseNow()); this.fly = btn('Voler', 'Voler ou reprendre le vélo', () => key('KeyF', 'f')); this.view = btn('Vue', 'Changer de vue', () => key('KeyV', 'v')); this.bell = btn('Dring', 'Sonnette', () => key('KeyB', 'b')); this.out = btn('Quitter la photo', 'Quitter la photo', () => key('KeyP', 'p'));
    const hold = (t, name, code) => { const b = el('tb', t, r); b.classList.add('alt'); b.setAttribute('aria-label', name); const on = (e) => { e.preventDefault(); player.keys.add(code); }, off = () => player.keys.delete(code); b.addEventListener('pointerdown', on); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, off); return b; }; this.up = hold('Monter', 'Monter', 'KeyE'); this.down = hold('Descendre', 'Descendre', 'KeyQ');
    // Manche flottant : il naît sous le pouce ; poussé à fond, on sprinte
    const S = 58; let a = null; const put = (x, y) => { const d = Math.hypot(x, y), k = d > S ? S / d : 1; this.nub.style.transform = `translate(${x * k}px,${y * k}px)`; const n = Math.min(1, d / S), z = n < 0.12 ? 0 : (n - 0.12) / 0.88, ux = d ? x / d : 0, uy = d ? y / d : 0; player.pad.x = Math.sign(ux) * Math.abs(ux * z) ** 1.4; player.pad.y = -uy * z; player.pad.boost = d > S * 1.35 && uy < -0.5; this.stick.classList.toggle('max', player.pad.boost); };
    const end = () => { a = null; put(0, 0); player.pad.x = player.pad.y = 0; player.pad.boost = false; this.stick.classList.remove('on', 'max'); };
    L.addEventListener('pointerdown', (e) => { L.setPointerCapture(e.pointerId); a = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.stick.style.left = `${a.x}px`; this.stick.style.top = `${a.y}px`; this.stick.classList.add('on'); put(0, 0); }); L.addEventListener('pointermove', (e) => { if (a?.id === e.pointerId) put(e.clientX - a.x, e.clientY - a.y); }); for (const n of ['pointerup', 'pointercancel']) L.addEventListener(n, (e) => { if (a?.id === e.pointerId) end(); });
    let b = null; R.addEventListener('pointerdown', (e) => { R.setPointerCapture(e.pointerId); b = { id: e.pointerId, x: e.clientX, y: e.clientY }; }); R.addEventListener('pointermove', (e) => { if (b?.id !== e.pointerId) return; player.mouse((e.clientX - b.x) * 2.1, (e.clientY - b.y) * 2.1); b.x = e.clientX; b.y = e.clientY; }); for (const n of ['pointerup', 'pointercancel']) R.addEventListener(n, () => { b = null; });
    this.end = end; for (const n of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(n, (e) => e.preventDefault());
  }
  update() { if (!TOUCH) return; const s = this.app.state, on = s === 'ride' || s === 'photo'; if (this.el.hidden === on) { this.el.hidden = !on; if (!on) { this.end(); this.player.keys.clear(); } } const m = `${s}${this.player.mode}`; if (m === this.m) return; this.m = m; const f = this.player.mode === 'fly', p = s === 'photo'; this.el.classList.toggle('fly', f); this.el.classList.toggle('photo', p); this.fly.textContent = f ? 'Vélo' : 'Voler'; }
}
