'use client';

import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';

/** Emit ELK's ready-to-run Worker as an asset, without client window folding. */
export function createDependencyGraphLayoutWorker(): Worker {
  return new Worker(elkWorkerUrl, { name: 'daoyuan-dependency-graph-layout' });
}
