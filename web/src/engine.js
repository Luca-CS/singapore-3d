// Rendu : WebGPU, ciel, soleil et ombres, occlusion, agrandissement temporel, halo, étalonnage.
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, attribute, reflect, cameraPosition, cameraViewMatrix, packNormalToRGB, unpackRGBToNormal, float, fog, fract, luminance, max, mix, mrt, normalView, normalize, output, pass, positionLocal, positionView, positionWorld, renderGroup, renderOutput, rtt, sampler, screenCoordinate, screenUV, sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4, velocity, wgslFn } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { Cascades } from './cascades.js';
import { cloudFn, cloudShade, lampLight, skyFn, surface } from './shaders.js';
import { SHUT_WGSL, TAG } from './hours.js';
import { M } from './mats.js';
import { TOUCH } from './shared.js';
import { gi, giAt, reflectAt, Relight } from './gi.js';

export const U = {
  sun: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), sunN: uniform(new THREE.Vector3(0.4, 0.8, 0.3)), zen: uniform(new THREE.Color()), hor: uniform(new THREE.Color()), anti: uniform(new THREE.Color()), glow: uniform(new THREE.Color()), lit: uniform(new THREE.Color()), shade: uniform(new THREE.Color()),
  night: uniform(0), glowK: uniform(0), hour: uniform(12), time: uniform(0), wet: uniform(0), haze: uniform(1), cover: uniform(0.46), lampOrg: uniform(new THREE.Vector2()), cam: uniform(new THREE.Vector2()), refl: uniform(1), sunCol: uniform(new THREE.Color()), ground: uniform(new THREE.Color()),
};
for (const k in U) U[k].setGroup(renderGroup); // une seule copie par rendu, et non une par objet
export const lampTex = new THREE.DataTexture(new Float32Array(256 * 128 * 4), 256, 128, THREE.RGBAFormat, THREE.FloatType); lampTex.needsUpdate = true;
export const QUALITY = {
  phone: { name: 'Téléphone', lite: true, scale: 0.6, ao: false, sh: [1024, 1024, 512], detail: 85, near: 380, trees: 0.5, probes: 2048 },
  low: { name: 'Basse', lite: true, scale: 0.55, ao: false, sh: [1024, 1024, 1024], detail: 110, near: 520, trees: 0.6, probes: 3072 },
  medium: { name: 'Standard', scale: 0.7, ao: true, sh: [2048, 1024, 2048], detail: 150, near: 720, trees: 0.85, probes: 6144 },
  high: { name: 'Haute', scale: 0.85, ao: true, sh: [2048, 2048, 2048], detail: 200, near: 900, trees: 1, probes: 8192 },
  film: { name: 'Film', scale: 1, ao: true, sh: [4096, 2048, 4096], detail: 260, near: 1200, trees: 1.3, probes: 12288 },
};

const cloudTex = new THREE.CanvasTexture(cloudNoise()); cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping; cloudTex.colorSpace = THREE.NoColorSpace; cloudTex.generateMipmaps = true; cloudTex.minFilter = THREE.LinearMipmapLinearFilter;
const skyAt = (dir, disc) => skyFn({ dir, sun: U.sun, zen: U.zen, hor0: U.hor, anti: U.anti, glow: U.glow, disc });
const clouds = (dir, base) => cloudFn({ tx: texture(cloudTex), sm: sampler(texture(cloudTex)), dir, sun: U.sun, base, lit: U.lit, shade: U.shade, time: U.time, cover: U.cover, cam: U.cam });

export async function createEngine(canvas, qName) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, reversedDepthBuffer: true, trackTimestamp: new URLSearchParams(location.search).has('gpu') });
  await renderer.init(); if (!renderer.backend.isWebGPUBackend) throw new Error('WebGPU indisponible');
  renderer.highPrecision = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1; renderer.info.autoReset = false;
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(68, 1, 0.08, 40000); camera.layers.enable(1);
  const E = { renderer, scene, camera, q: QUALITY[qName] ?? QUALITY.high, qName }; E.relight = new Relight(E);

  // ── Ciel ──
  const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }); const sd = normalize(positionLocal);
  const stars = Fn(() => { const g = sd.mul(260), p = g.floor(); const h = fract(p.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453)); return smoothstep(0.996, 1, h).mul(smoothstep(0.32, 0.05, fract(g).sub(0.5).length())).mul(U.night).mul(sd.y.clamp(0, 1)).mul(0.5); });
  skyMat.colorNode = clouds(sd, skyAt(sd, float(1)).add(stars()));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), skyMat); dome.frustumCulled = false; dome.renderOrder = -10; dome.layers.enable(5); scene.add(dome); E.dome = dome;
  // Ambiance : même ciel, avec un sol et une ligne de toits pour que les vitres reflètent une ville et pas le vide
  const envScene = new THREE.Scene(); const envMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  envMat.colorNode = Fn(() => { const a = sd.x.atan(sd.z); const sky = clouds(sd, skyAt(sd, float(0))); const h = a.mul(9).sin().mul(0.035).add(a.mul(23).sin().mul(0.03)).add(0.13); const roofs = smoothstep(h.sub(0.03), h.add(0.03), sd.y); const wall = mix(U.ground, U.hor.mul(0.42), 0.4); return mix(mix(U.ground, wall, smoothstep(-0.15, 0.05, sd.y)), sky, roofs); })();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), envMat)); const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;
  E.updateEnv = () => { envRT = pmrem.fromScene(envScene, 0, 0.1, 100, { size: 256, renderTarget: envRT }); scene.environment = envRT.texture; };

  // Brume : la couleur vient du ciel derrière, donc pas de bande visible à l'horizon
  const vd = normalize(positionWorld.sub(cameraPosition)); const fogDir = normalize(vec3(vd.x, max(vd.y, 0.02), vd.z)); const d = positionView.length();
  const fogF = float(1).sub(d.sub(40).max(0).mul(U.haze).mul(-0.000135).exp()).mul(mix(1, 0.35, smoothstep(0, 400, positionWorld.y))).clamp(0, 0.985);
  scene.fogNode = fog(skyAt(fogDir, float(0)), fogF);

  // ── Soleil ──
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; scene.add(sun, sun.target); E.sun = sun;
  const makeShadow = () => { const [a, b, c] = E.q.sh; E.csm = new Cascades(sun, [{ r: 26, size: a, bias: -0.00004, normalBias: 0.02, depth: 700, back: 500, soft: 1.6, layer: 2 }, { r: 120, size: b, bias: -0.0001, normalBias: 0.08, depth: 900, back: 650, soft: 1.3, layer: 3 }, { r: 720, size: c, bias: -0.0003, normalBias: 0.5, depth: 2600, back: 1800, soft: 1, layer: 4 }]); sun.shadow.shadowNode = E.csm; E.csm.veil = (wp) => cloudShade({ tx: texture(cloudTex), sm: sampler(texture(cloudTex)), wp, sun: U.sunN, time: U.time, cover: U.cover, night: U.night }); };
  makeShadow();

  // ── Post-traitement ──
  const pipe = new THREE.RenderPipeline(renderer); E.pipe = pipe;
  E.buildPost = () => {
    const sp = pass(scene, camera); sp.setMRT(mrt({ output, normal: packNormalToRGB(normalView), velocity })); sp.setResolutionScale(E.q.scale); E.scenePass = sp;
    sp.getTexture('normal').type = THREE.UnsignedByteType; const col = sp.getTextureNode('output'), dep = sp.getTextureNode('depth'), vel = sp.getTextureNode('velocity');
    let beauty = col;
    if (E.q.ao) { const nrm = sp.getTextureNode('normal'); const g = ao(dep, nrm.sample ? nodeNormal(nrm) : nrm, camera); g.resolutionScale = 0.5 * E.q.scale; g.radius.value = 1.6; g.thickness.value = 1.5; g.scale.value = 1.15; g.samples.value = 10; g.useTemporalFiltering = true; E.aoPass = g; const a = g.getTextureNode().sample(screenUV).r; const l = luminance(col.rgb); const k = mix(a, 1, smoothstep(0.35, 1.6, l).mul(0.65)); const view = sp.getLinearDepthNode(); const fade = smoothstep(0.004, 0.014, view); beauty = vec4(col.rgb.mul(mix(k, 1, fade)), 1); }
    /* Rayons du soleil : on remonte vers le disque, chaque morceau de ciel dégagé éclaire l'air ; le bruit est lissé par l'accumulation temporelle */
    if (!E.q.lite) { const base = beauty; beauty = Fn(() => {
      const o = base.toVar(); If(E.ray.z.greaterThan(0.002), () => {
        const n = fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189).add(U.time.mul(37.3).fract())); const to = E.ray.xy.sub(screenUV).toVar(), a = float(0).toVar();
        Loop(14, ({ i }) => { const q = screenUV.add(to.mul(float(i).add(n).div(14).mul(0.92))); const inside = q.x.greaterThan(0).and(q.x.lessThan(1)).and(q.y.greaterThan(0)).and(q.y.lessThan(1)); a.addAssign(inside.and(dep.sample(q).r.lessThanEqual(0)).select(float(1), float(0))); });
        const far = to.mul(vec2(1.78, 1)).length(); const air = float(1).sub(depthToZ(dep.sample(screenUV).r).mul(-0.011).exp()); o.rgb.addAssign(U.glow.mul(a.div(14).mul(far.mul(-3).exp()).mul(E.ray.z).mul(air))); }); return o; })(); }
    const b = rtt(beauty); b.setResolutionScale(E.q.scale); const t = taau(b, dep, vel, camera); E.taau = t; const tt = t.getTextureNode();
    const bl = bloom(tt, 0.22, 0.55, 1.1); E.bloom = bl;
    const sh = E.q.lite ? tt : sharpen(tt, E.crisp); E.sharp = sh;
    E.compose = () => {
    E.dof?.dispose(); E.dof = null; let im = sh; if (E.shot) { const vz = sp.getViewZNode(), at = depthToZ(dep.sample(vec2(0.5, 0.5)).r).clamp(0.6, 900); im = E.dof = dof(sh, vz, at, at.mul(at).mul(0.16).add(0.5), 5.5); } /* mode photo : la mise au point suit le centre de l'image */
    const c = im.rgb.add(bl.rgb); const p = screenUV.sub(0.5); const vig = float(1).sub(p.dot(p).mul(0.32));
    const tone = renderOutput(vec4(c.mul(vig), 1)); const lum = luminance(tone.rgb); const sat = mix(vec3(lum), tone.rgb, E.sat); const con = sat.sub(0.5).mul(E.con).add(0.5);
    const gr = fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189).add(U.time.mul(61.7).fract())).sub(0.5); /* grain léger, qui efface aussi les bandes dans le ciel */ pipe.outputNode = vec4(con.add(gr.mul(mix(0.016, 0.006, lum)).mul(E.grain)), 1); pipe.outputColorTransform = false; pipe.needsUpdate = true; }; E.compose();
  };
  const depthToZ = (d) => float(camera.near * camera.far).div(d.mul(camera.far - camera.near).add(camera.near)); /* profondeur inversée : 1 au plus près, 0 à l'infini */
  E.setShot = (on) => { if (!!E.shot === on) return; E.shot = on; E.compose(); };
  const nodeNormal = (n) => { const f = Fn(() => unpackRGBToNormal(n.sample(screenUV)))(); f.sample = (u) => unpackRGBToNormal(n.sample(u)); return f; };
  E.ray = uniform(new THREE.Vector3()); E.crisp = uniform(0.55); E.grain = uniform(0.5); E.sat = uniform(1.13); E.con = uniform(1.1); E.buildPost();
  E.setQuality = (name) => { E.qName = name; E.q = QUALITY[name]; E.csm.dispose(); makeShadow(); E.buildPost(); scene.traverse((o) => { if (o.material && o.receiveShadow) o.material.needsUpdate = true; }); };
  E.setScale = (s) => { E.scenePass.setResolutionScale(s); };
  E.resize = () => { const w = E.fixed?.[0] ?? innerWidth, h = E.fixed?.[1] ?? innerHeight; renderer.setPixelRatio(E.fixed ? 1 : Math.min(devicePixelRatio, TOUCH ? 2 : 1.5)); renderer.setSize(w, h, !E.fixed); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  /* L'œil s'adapte : luminance moyenne de l'image finale, lue sans attendre la carte graphique */
  const D = renderer.backend.device; E.eye = 1; E.seen = 0; const mb = D.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), rb = D.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const mp = D.createComputePipeline({ layout: 'auto', compute: { entryPoint: 'main', module: D.createShaderModule({ code: `@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> o: vec4<f32>;
@compute @workgroup_size(1) fn main() { let s = vec2<f32>(textureDimensions(t)); var a = 0.0; var w = 0.0; for (var j = 0; j < 24; j++) { for (var i = 0; i < 40; i++) { let u = (vec2<f32>(f32(i), f32(j)) + 0.5) / vec2<f32>(40.0, 24.0); let c = textureLoad(t, vec2<i32>(u * s), 0).rgb; let l = clamp(dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)), 0.0005, 4.0); let q = u - vec2<f32>(0.5, 0.55); let k = exp(-dot(q, q) * 4.0); a += log2(l) * k; w += k; } } o = vec4<f32>(a / w, 0.0, 0.0, 0.0); }` }) } });
  let metering = false, mn = 0; const meter = () => {
    if (metering || ++mn % 5) return; const tex = renderer.backend.get(E.taau.getTextureNode().value).texture; if (!tex) return; metering = true; const e = D.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(mp); p.setBindGroup(0, D.createBindGroup({ layout: mp.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: { buffer: mb } }] })); p.dispatchWorkgroups(1); p.end(); e.copyBufferToBuffer(mb, 0, rb, 0, 16); D.queue.submit([e.finish()]);
    rb.mapAsync(GPUMapMode.READ).then(() => { E.seen = 2 ** new Float32Array(rb.getMappedRange())[0]; rb.unmap(); metering = false; }).catch(() => { metering = false; });
  };
  E.adapt = (dt, now) => { if (E.seen) { const key = 0.2 * (1 - E.night) + 0.034 * E.night, want = Math.min(1.45, Math.max(0.78, (key / E.seen) ** 0.42)); E.eye += (want - E.eye) * (now ? 1 : 1 - Math.exp(-dt * (want < E.eye ? 2.4 : 1.1))); } renderer.toneMappingExposure = E.expo * E.eye; };
  const rv = new THREE.Vector3(); const rays = () => { camera.updateMatrixWorld(); const s = U.sun.value, k = rv.copy(s).transformDirection(camera.matrixWorldInverse); if (k.z > -0.05) { E.ray.value.z = 0; return; } const f = camera.projectionMatrix.elements, u = 0.5 + (0.5 * k.x * f[0]) / -k.z, v = 0.5 - (0.5 * k.y * f[5]) / -k.z; const out = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) - 0.5, S = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    E.ray.value.set(u, v, 0.2 * (1 - S(0, 0.35, out)) * S(-0.02, 0.06, s.y) * (1 - E.night) * (1 - (E.weather?.grey ?? 0)) * Math.min(1.6, 0.4 + 0.6 * U.haze.value)); };
  E.render = (water) => { rays(); renderer.info.reset(); E.mirror?.render(water && !E.q.lite); pipe.render(); meter(); };
  return E;
}

/** Heure → soleil et couleurs. h en heures (SGT) ; Singapour : lever ~7 h, coucher ~19 h. */
export function setTimeOfDay(E, h) {
  // Position réelle du soleil : latitude 1,28° N, déclinaison de fin d'année, midi solaire à 13 h 05.
  const H = ((h - 13.08) * Math.PI) / 12, la = 0.0224, de = -0.35; const y = Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(H);
  const s = new THREE.Vector3(-Math.cos(de) * Math.sin(H), y, -(Math.cos(la) * Math.sin(de) - Math.sin(la) * Math.cos(de) * Math.cos(H))).normalize(); const day = THREE.MathUtils.smoothstep(y, -0.06, 0.32), low = 1 - THREE.MathUtils.smoothstep(Math.abs(y), 0.02, 0.36), dusk = low * THREE.MathUtils.smoothstep(y, -0.24, 0.02), night = 1 - THREE.MathUtils.smoothstep(y, -0.13, 0.09);
  const C = (r, g, b) => new THREE.Color(r, g, b); const m = (n, d, l) => n.clone().lerp(d, day).lerp(l, dusk * 0.85);
  U.zen.value.copy(m(C(0.006, 0.009, 0.02), C(0.13, 0.31, 0.72), C(0.13, 0.21, 0.46))); U.hor.value.copy(m(C(0.045, 0.04, 0.042), C(0.62, 0.78, 0.95), C(0.86, 0.5, 0.32))); U.anti.value.copy(m(C(0.038, 0.037, 0.045), C(0.6, 0.77, 0.96), C(0.4, 0.39, 0.5))); U.glow.value.copy(m(C(0.01, 0.01, 0.016), C(1.1, 0.98, 0.8), C(1.9, 0.72, 0.24)));
  U.lit.value.copy(m(C(0.05, 0.045, 0.05), C(1.55, 1.52, 1.48), C(0.98, 0.66, 0.56))); U.shade.value.copy(m(C(0.02, 0.02, 0.028), C(0.6, 0.68, 0.8), C(0.33, 0.31, 0.42))); U.ground.value.copy(m(C(0.03, 0.026, 0.022), C(0.3, 0.29, 0.26), C(0.24, 0.17, 0.13)));
  // Couverture nuageuse : 0 éclaircies, 1 ciel bouché ; la pluie assombrit encore
  const W = E.weather ?? { grey: 0, rain: 0 }, gr = W.grey, dim = 1 - 0.42 * W.rain; const greyOf = (c, k) => { const l = c.r * 0.25 + c.g * 0.6 + c.b * 0.15; c.lerp(new THREE.Color(l * 0.94, l, l * 1.04), k * gr).multiplyScalar(1 - (1 - dim) * gr); }; greyOf(U.zen.value, 0.8); greyOf(U.hor.value, 0.7); greyOf(U.anti.value, 0.7); greyOf(U.lit.value, 0.8); greyOf(U.shade.value, 0.6); U.lit.value.multiplyScalar(1 - 0.38 * gr); U.glow.value.multiplyScalar(1 - 0.92 * gr); U.cover.value = 0.46 + 0.32 * gr; U.wet.value = W.rain; const sunK = Math.max(0, 1 - 1.02 * gr);
  U.night.value = night; U.hour.value = h; const isDay = y > 0.0; const ls = isDay ? s : new THREE.Vector3(-0.45, 0.72, 0.4).normalize(); U.sun.value.copy(s); U.sunN.value.copy(ls);
  E.sun.color.copy(isDay ? C(1, 0.955, 0.87).lerp(C(1, 0.52, 0.24), low) : C(0.55, 0.65, 1)); E.sun.intensity = isDay ? 5.6 * THREE.MathUtils.smoothstep(y, 0, 0.3) + 0.25 * low : 0.035; E.sun.intensity *= isDay ? sunK : 1; U.sunCol.value.copy(E.sun.color).multiplyScalar(E.sun.intensity);
  E.sun.position.copy(ls).multiplyScalar(500); E.sun.target.position.set(0, 0, 0); E.scene.environmentIntensity = 0.72 + 0.28 * night + 0.5 * gr; E.expo = 0.92 + night * 0.62; if (E.csm) E.csm.dirty = true; E.updateEnv(); E.night = night; E.hour = h;
  /* lumière indirecte : ciel moyen, soleil, vitrines ouvertes plus ou moins tard */
  const cv = U.cover.value * 0.8, amb = gi.amb.value.copy(U.zen.value).multiplyScalar(0.55).add(U.hor.value.clone().add(U.anti.value).multiplyScalar(0.225)).multiplyScalar(1 - cv).add(U.lit.value.clone().lerp(U.shade.value, 0.6).multiplyScalar(cv)).multiplyScalar(E.scene.environmentIntensity); const open = h > 6 && h < 22 ? 1 : h < 23.5 && h > 6 ? 1 - (h - 22) * 0.5 : 0.25; U.glowK.value = night * open * 0.75 + (1 - night) * 0.05;
  const sc = U.sunCol.value; gi.far.value.setRGB(0.13 * (sc.r * Math.max(0, ls.y) * 0.318 + amb.r * 0.8), 0.13 * (sc.g * Math.max(0, ls.y) * 0.318 + amb.g * 0.8), 0.12 * (sc.b * Math.max(0, ls.y) * 0.318 + amb.b * 0.8)); E.gi = { sun: ls.clone(), sunC: sc, night, glow: U.glowK.value };
}

/** Bruit raccordable pour les nuages, trois octaves dans R, V, B. */
function cloudNoise() {
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), im = x.createImageData(N, N); const H = (a, b, s) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(s, 144269); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vn = (u, v, p, s) => { const i = Math.floor(u * p), j = Math.floor(v * p), f = u * p - i, g = v * p - j; const a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g); const q = (m, n) => H(((m % p) + p) % p, ((n % p) + p) % p, s); return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
  const fb = (u, v, p, s, o) => { let r = 0, w = 1, t = 0; for (let k = 0; k < o; k++) { r += vn(u, v, p, s + k) * w; t += w; w *= 0.52; p *= 2; } return r / t; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = i / N, v = j / N, k = (j * N + i) * 4; const st = (q) => Math.max(0, Math.min(255, (q - 0.5) * 1.75 * 255 + 128)); im.data[k] = st(fb(u, v, 6, 1, 6)); im.data[k + 1] = st(fb(u, v, 7, 20, 6)); im.data[k + 2] = st(fb(u, v, 16, 40, 5)); im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); return cv;
}

// ── Matières ──
export async function loadLayers(base, onStep) {
  const list = await (await fetch(`${base}tex/layers.json`)).json(); const N = TOUCH ? 512 : 1024, n = list.length; const make = (srgb) => { const t = new THREE.DataArrayTexture(new Uint8Array(N * N * 4 * n), N, N, n); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
  const A = make(true), B = make(false); let done = 0; const src = `onmessage=async({data})=>{const b=await createImageBitmap(await(await fetch(data.u)).blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'});const c=new OffscreenCanvas(${N},${N}),x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(b,0,0,${N},${N});const d=x.getImageData(0,0,${N},${N}).data;postMessage({i:data.i,d},[d.buffer])}`; const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const jobs = list.flatMap(([name], i) => [[A, i, `${name}_a`], [B, i, `${name}_n`]]); const W = Array.from({ length: 6 }, () => new Worker(url));
  await Promise.all(W.map(async (w) => { while (jobs.length) { const [t, i, f] = jobs.shift(); await new Promise((res) => { w.onmessage = ({ data }) => { t.image.data.set(data.d, i * N * N * 4); res(); }; w.postMessage({ i, u: new URL(`${base}tex/${f}.webp`, location.href).href }); }); onStep?.(++done / (n * 2)); } w.terminate(); }));
  A.needsUpdate = B.needsUpdate = true; return { A, B };
}

const shutAt = wgslFn(SHUT_WGSL);
export const lampAt = (n) => lampLight({ g: texture(lampTex), wp: positionWorld, n, org: U.lampOrg, night: U.night });

/** vernis, vitres et chromes des véhicules proches : reflet net de la rue */
export const coatAt = (N, k, f0) => Fn(() => {
  const o = vec3(0).toVar(), d = positionWorld.distance(cameraPosition), w = k.mul(smoothstep(110, 60, d)).toVar();
  If(w.greaterThan(0.01), () => { const v = normalize(positionWorld.sub(cameraPosition)), r = normalize(reflect(v, N)).toVar(); const hz = skyAt(normalize(vec3(r.x, max(r.y, 0.02), r.z)), float(0)).toVar(); const F = float(1).sub(max(v.negate().dot(N), 0)).pow(5).mul(float(1).sub(f0)).add(f0); o.assign(reflectAt(r, clouds(r, hz), hz, U).mul(F).mul(w)); }); return o;
})();

export function worldMaterial(layers, { far = false, maskTex = null } = {}) {
  const m = new THREE.MeshStandardNodeMaterial(); const tint = varying(attribute('tint', 'vec4')), mt = varying(attribute('mat', 'vec4').mul(255)); 
  const nrm = varying(attribute('normal', 'vec3')); const s = surface({ tA: texture(layers.A), sA: sampler(texture(layers.A)), tN: texture(layers.B), sN: sampler(texture(layers.B)), wp: positionWorld, n0: nrm, uv: uv(), tint, mt, eye: cameraPosition, night: U.night, time: U.time, wet: U.wet, hour: U.hour }).toVar();
  const alb = s.element(0), nn = s.element(1), em = s.element(2); m.colorNode = alb.rgb; m.roughnessNode = alb.a; m.metalnessNode = nn.a; m.normalNode = normalize(cameraViewMatrix.mul(vec4(nn.xyz, 0)).xyz); 
  /* vitrages et sols mouillés : reflet du quartier (relief) et du ciel, à la place de l'ambiance floue */
  const mir = s.element(3), G = giAt(nn.xyz).toVar(); m.aoNode = em.a.mul(G.a).mul(float(1).sub(mir.a));
  m.emissiveNode = Fn(() => {
    const o = em.rgb.add(alb.rgb.mul(lampAt(nn.xyz).add(G.rgb).add(gi.amb.mul(G.a).mul(mir.a).mul(0.6)))).toVar();
    If(mir.a.greaterThan(0.01), () => {
      const v = normalize(positionWorld.sub(cameraPosition)), r0 = reflect(v, nn.xyz), r = normalize(vec3(r0.x, far ? max(r0.y, 0.01) : r0.y, r0.z)).toVar(); const up = normalize(vec3(r.x, max(r.y, 0.02), r.z)); const hz = skyAt(up, float(0)).toVar(), sk = clouds(r, hz); const f = float(1).sub(max(v.negate().dot(nn.xyz), 0)).pow(5); const F = mir.rgb.add(vec3(1).sub(mir.rgb).mul(f).mul(0.92));
      const c = far ? mix(gi.amb.mul(0.28), sk, smoothstep(-10, 70, positionWorld.y.add(r0.y.mul(120)))) : reflectAt(r, sk, hz, U); o.addAssign(c.mul(F).mul(mir.a).mul(U.refl));
    }); return o;
  })();
  if (!far) { // toiles, stores et vêtements pendus : léger mouvement d'air
    const tag = attribute('mat', 'vec4').w.mul(255).round(), cloth = tag.equal(3); const w = sin(U.time.mul(2.1).add(positionLocal.x.mul(1.9)).add(positionLocal.z.mul(1.6))).mul(0.022).add(sin(U.time.mul(3.7).add(positionLocal.x.mul(4.3)).add(positionLocal.y.mul(3))).mul(0.011)); /* étals, tables et chevalets rentrés à la fermeture */ const q = tag.sub(TAG), own = q.greaterThanEqual(0).and(q.lessThan(112)).and(attribute('mat', 'vec4').x.mul(255).round().notEqual(M.light)); const gone = own.and(shutAt({ t: q.div(8).floor(), k: q.mod(8), h: U.hour }).greaterThan(0.5)); m.positionNode = positionLocal.add(attribute('normal', 'vec3').mul(cloth.select(w, 0))).sub(vec3(0, gone.select(80, 0), 0)); }
  if (far) { const cell = attribute('tint', 'vec4').w.mul(255); const o = uniform(new THREE.Vector2()).onObjectUpdate(({ object }, self) => self.value.set(object.userData.cx ?? 0, object.userData.cy ?? 0)); const c = o.add(vec2(cell.mod(4), cell.div(4).floor())).add(0.5).div(256); const on = texture(maskTex, c).level(0).r; m.positionNode = on.greaterThan(0.5).select(vec3(0, -900, 0), positionLocal); }
  return m;
}
