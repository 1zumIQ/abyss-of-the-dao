import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { findWorkerClassMismatches } from './worker-classes';

let root: string | undefined;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

function usingWorker(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'daoyuan-worker-classes-'));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return root;
}

const bindings = {
  durable_objects: { bindings: [
    { name: 'FEED', class_name: 'Feed' },
    { name: 'REMOTE', class_name: 'Remote', script_name: 'other-worker' },
  ] },
  workflows: [{ binding: 'RUN', name: 'run', class_name: 'RunWorkflow' }],
  containers: [{ name: 'sandbox', class_name: 'Sandbox' }],
};
const entry = [
  "export { Feed } from './feed';",
  "export { RunWorkflow, type RunParams } from './run';",
  'export class Sandbox {}',
  'export class Loopback {}',
  'export const Admin = {};',
  'export default {};',
].join('\n');

describe('Worker class bindings', () => {
  it('accepts every bound class exported and every exported class bound or reached through ctx.exports', () => {
    const project = usingWorker({
      'wrangler.jsonc': JSON.stringify({
        main: 'src/worker.ts',
        exports: {
          default: { type: 'worker' },
          Admin: { type: 'worker' },
          Store: { type: 'durable-object', storage: 'sqlite' },
          Retired: { type: 'durable-object', state: 'deleted' },
        },
        ...bindings,
        env: { preview: bindings },
      }),
      'src/worker.ts': entry,
      'src/run.ts': 'export function loop(ctx) { return ctx.exports.Loopback; }',
      'src/run.test.ts': 'ctx.exports.Unused;',
    });
    expect(findWorkerClassMismatches(project, { buildEntryCode: "export { Store } from 'adapter';" })).toEqual([]);
  });

  it('names a bound class the entry does not export and an exported class an environment does not bind', () => {
    const project = usingWorker({
      'wrangler.jsonc': JSON.stringify({
        main: 'src/worker.ts',
        exports: { Admin: { type: 'worker' } },
        ...bindings,
        env: {
          preview: {
            ...bindings,
            workflows: [{ binding: 'RUN', name: 'run', class_name: 'RenamedWorkflow' }],
          },
        },
      }),
      'src/worker.ts': entry,
    });
    expect(findWorkerClassMismatches(project)).toEqual([
      'src/worker.ts exports Loopback, which wrangler.jsonc top level does not bind.',
      'wrangler.jsonc env.preview workflows names RenamedWorkflow, which src/worker.ts does not export.',
      'src/worker.ts exports RunWorkflow, which wrangler.jsonc env.preview does not bind.',
      'src/worker.ts exports Loopback, which wrangler.jsonc env.preview does not bind.',
    ]);
  });
});
