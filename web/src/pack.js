// Format binaire commun au générateur (Node) et au jeu : [u32 taille JSON][JSON][tableaux typés alignés sur 4].
const TYPES = { i1: Int8Array, u1: Uint8Array, i2: Int16Array, u2: Uint16Array, i4: Int32Array, u4: Uint32Array, f4: Float32Array };
const nameOf = (a) => Object.keys(TYPES).find((k) => a instanceof TYPES[k]);

export function encodePack(meta, arrays) {
  const dir = {}; let off = 0;
  for (const [k, a] of Object.entries(arrays)) { dir[k] = [nameOf(a), off, a.length]; off += (a.byteLength + 3) & ~3; }
  let json = new TextEncoder().encode(JSON.stringify({ meta, dir }));
  const pad = (4 - (json.length % 4)) % 4;
  if (pad) { const j = new Uint8Array(json.length + pad).fill(32); j.set(json); json = j; }
  const out = new Uint8Array(4 + json.length + off);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  for (const [k, a] of Object.entries(arrays)) out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 4 + json.length + dir[k][1]);
  return out;
}

export function decodePack(buffer) {
  const n = new DataView(buffer).getUint32(0, true);
  const { meta, dir } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const arrays = {};
  for (const [k, [t, off, len]] of Object.entries(dir)) arrays[k] = new TYPES[t](buffer, 4 + n + off, len);
  return { meta, ...arrays };
}
