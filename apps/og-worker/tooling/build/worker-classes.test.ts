import { fileURLToPath } from 'node:url';

import { findWorkerClassMismatches } from '@daoyuan/workers-builds/worker-classes';
import { expect, it } from 'vitest';

it('binds exactly the Durable Object classes and entrypoints the Worker exports', () => {
  expect(findWorkerClassMismatches(fileURLToPath(new URL('../..', import.meta.url)))).toEqual([]);
});
