import { fileURLToPath } from 'node:url';

import { findWorkerClassMismatches } from '@daoyuan/workers-builds/worker-classes';
import { expect, it } from 'vitest';

it('binds exactly the classes the Worker exports, which are none', () => {
  expect(findWorkerClassMismatches(fileURLToPath(new URL('../..', import.meta.url)))).toEqual([]);
});
