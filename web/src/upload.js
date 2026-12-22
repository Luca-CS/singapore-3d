// Envoi progressif des maillages à la carte graphique. Sans lui, three.js envoie chaque maillage entier la première fois qu'il entre dans le champ : tourner la tête en expédiait des dizaines d'un coup.
const SLICE = 131072;
export class Uploader {
  constructor(renderer) { this.b = renderer.backend; this.on = !!this.b.isWebGPUBackend; }
  /** avance un lot { geos } d'au plus « budget » octets ; renvoie les octets envoyés, et lot.done une fois fini */
  step(job, budget) {
    if (!this.on) { job.done = true; return 0; } job.q ??= job.geos.flatMap((g) => (g ? [[g.index, 1], ...Object.values(g.attributes).map((a) => [a, 0])] : [])).filter((x) => x[0]); job.i ??= 0; job.at ??= 0; let sent = 0; const dev = this.b.device;
    while (job.i < job.q.length && sent < budget) {
      const [a, idx] = job.q[job.i], A = a.array; if (!A.byteLength || A.byteLength % 4) { job.i++; job.at = 0; continue; } /* cas rare : laissé à three.js */
      job.buf ??= dev.createBuffer({ size: A.byteLength, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST | (idx ? GPUBufferUsage.INDEX : GPUBufferUsage.VERTEX) });
      const n = Math.min(SLICE, A.byteLength - job.at); dev.queue.writeBuffer(job.buf, job.at, A.buffer, A.byteOffset + job.at, n); job.at += n; sent += n;
      if (job.at >= A.byteLength) { this.b.get(a).buffer = job.buf; job.buf = undefined; job.at = 0; job.i++; }
    }
    job.done = job.i >= job.q.length; return sent;
  }
  /** libère une géométrie, qu'elle ait déjà été dessinée ou seulement envoyée */
  free(g) { if (!g) return; g.dispose(); if (this.on) for (const a of [g.index, ...Object.values(g.attributes)]) if (a && this.b.get(a).buffer) this.b.destroyAttribute(a); }
  drop(job) { job.buf?.destroy(); job.geos.forEach((g) => this.free(g)); }
}
