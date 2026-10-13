'use client';

// Keep URL emission separate from new Worker so Next treats the library's
// ready-to-run script as an asset, rather than recompiling its realm checks.
const elkWorkerUrl = new URL('elkjs/lib/elk-worker.min.js', import.meta.url);

/** The API and library Worker are emitted from the same pinned dependency. */
export function createDependencyGraphLayoutWorker(): Worker {
  return new Worker(elkWorkerUrl.href, { name: 'daoyuan-dependency-graph-layout' });
}
