import { fileURLToPath } from 'node:url';

import { findWorkerClassMismatches } from '@daoyuan/workers-builds/worker-classes';
import { expect, it } from 'vitest';

import { wikiResponseStoreAdapter } from './response-store-adapter';

it('binds exactly the Durable Object classes and entrypoints the Worker exports', () => {
  // The id under which the Cloudflare Vite plugin hands the adapter the Worker entry.
  const buildEntryCode = wikiResponseStoreAdapter.cdn.output.transformHostEntry({
    code: '',
    id: 'virtual:cloudflare/worker-entry',
  });
  expect(buildEntryCode).toEqual(expect.stringContaining('CacheMetadata'));
  expect(findWorkerClassMismatches(
    fileURLToPath(new URL('../..', import.meta.url)),
    { buildEntryCode: buildEntryCode ?? '' },
  )).toEqual([]);
});
