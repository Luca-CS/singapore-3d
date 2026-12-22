// Trois cartes d'ombre concentriques autour du joueur : 1 et 2 chaque image, la 3 (loin) seulement quand il a bougé.
import { Matrix4, Object3D, ShadowBaseNode, Vector3 } from 'three/webgpu';
import { Fn, If, float, interleavedGradientNoise, positionWorld, renderGroup, screenCoordinate, shadow, uniform, vec3, abs, max } from 'three/tsl';

class LwLight extends Object3D { constructor() { super(); this.target = new Object3D(); } }
const _m = new Matrix4(), _i = new Matrix4(), _c = new Vector3(), _d = new Vector3(), _up = new Vector3(0, 1, 0);

export class Cascades extends ShadowBaseNode {
  static get type() { return 'SgCascades'; }
  constructor(light, cfg) { super(light); this.cfg = cfg; this.focus = new Vector3(); this.items = null; this.lx = uniform(new Vector3(1, 0, 0)).setGroup(renderGroup); this.ly = uniform(new Vector3(0, 0, 1)).setGroup(renderGroup); this.dirty = true; this.frameNo = 0; }
  init() {
    this.items = this.cfg.map((c) => {
      const l = new LwLight(); l.castShadow = true; const s = this.light.shadow.clone(); s.mapSize.set(c.size, c.size); s.bias = c.bias; s.normalBias = c.normalBias; s.radius = c.soft ?? 1.5; s.autoUpdate = false; s.needsUpdate = true;
      const k = s.camera; k.left = -c.r; k.right = c.r; k.top = c.r; k.bottom = -c.r; k.near = 1; k.far = c.depth; k.updateProjectionMatrix(); l.shadow = s; k.layers.set(0); k.layers.enable(c.layer);
      return { c, l, node: shadow(l, s), center: uniform(new Vector3()).setGroup(renderGroup), last: new Vector3(1e9, 0, 0) };
    });
  }
  build(builder) { builder.addSequentialNode(this); return super.build(builder); }
  setup() {
    if (!this.items) this.init();
    return Fn((builder) => {
      this.setupShadowPosition(builder);
      const ret = float(1).toVar(); const ign = interleavedGradientNoise(screenCoordinate.xy).mul(0.1).toVar();
      const inside = (it) => { const v = positionWorld.sub(it.center); return max(abs(v.dot(this.lx)), abs(v.dot(this.ly))).div(it.c.r).add(ign).lessThan(0.97); };
      const [a, b, c] = this.items;
      If(inside(a), () => { ret.assign(a.node); }).ElseIf(inside(b), () => { ret.assign(b.node); }).ElseIf(inside(c), () => { ret.assign(c.node); });
      return vec3(this.veil ? ret.mul(this.veil(positionWorld)) : ret);
    })();
  }
  updateBefore(frame) {
    if (this.lastFrame === frame.frameId) return; this.lastFrame = frame.frameId; // un seul rendu d'ombres par image, miroir compris
    const L = this.light, parent = L.parent; if (!parent) return; this.frameNo++;
    _d.subVectors(L.target.position, L.position).normalize(); _m.lookAt(L.position, L.target.position, _up); _i.copy(_m).invert(); this.lx.value.setFromMatrixColumn(_m, 0); this.ly.value.setFromMatrixColumn(_m, 1);
    this.items.forEach((it, n) => {
      if (!it.l.parent) { parent.add(it.l.target); parent.add(it.l); }
      const moved = it.last.distanceTo(this.focus); const go = this.dirty || (n === 0) || (n === 1 && (this.frameNo % 2 === 0 || moved > it.c.r * 0.3)) || (n > 1 && moved > it.c.r * 0.12); if (!go) return;
      it.last.copy(this.focus); const tx = (2 * it.c.r) / it.c.size; _c.copy(this.focus).applyMatrix4(_i); _c.x = Math.round(_c.x / tx) * tx; _c.y = Math.round(_c.y / tx) * tx; _c.applyMatrix4(_m); it.center.value.copy(_c);
      it.l.position.copy(_c).addScaledVector(_d, -it.c.back); it.l.target.position.copy(_c); it.l.updateMatrixWorld(); it.l.target.updateMatrixWorld(); it.l.shadow.needsUpdate = true;
    });
    this.dirty = false;
  }
  dispose() { for (const it of this.items ?? []) { it.l.target.removeFromParent(); it.l.removeFromParent(); } super.dispose(); }
}
