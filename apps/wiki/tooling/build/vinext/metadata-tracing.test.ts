// @vitest-environment node

import { beforeEach, expect, it, vi } from 'vitest';

import { resolveAppPageHead } from '../../../node_modules/vinext/dist/server/app-page-head.js';
import { registerFrameworkTracingIntegration } from '../../../node_modules/vinext/dist/server/tracer.js';
import { notFound, redirect } from '../../../node_modules/vinext/dist/shims/navigation-errors.js';

const metadataSpan = { recordException: vi.fn(), setAttribute: vi.fn(), setErrorStatus: vi.fn() };
registerFrameworkTracingIntegration({
  id: 'test-metadata-spans',
  enterSpan(_descriptor, callback) { return callback(metadataSpan); },
});
beforeEach(() => vi.clearAllMocks());

function resolveMetadata(generateMetadata: () => never) {
  return resolveAppPageHead({
    layoutModules: [], metadataRoutes: [], params: { id: 'missing' },
    routePath: '/packages/[id]', routeSegments: ['packages', '[id]'],
    pageModule: { generateMetadata },
  });
}

it.each([
  ['NEXT_HTTP_ERROR_FALLBACK;404', notFound],
  ['NEXT_REDIRECT;;%2Flogin', () => redirect('/login')],
  ['NEXT_NOT_FOUND', () => { throw Object.assign(new Error('Missing'), { digest: 'NEXT_NOT_FOUND' }); }],
] as const)('propagates the metadata navigation digest %s without failing its span', async (digest, navigate) => {
  await expect(resolveMetadata(navigate)).rejects.toMatchObject({ digest });
  expect(metadataSpan.recordException).not.toHaveBeenCalled();
  expect(metadataSpan.setErrorStatus).not.toHaveBeenCalled();
  expect(metadataSpan.setAttribute).not.toHaveBeenCalledWith('error.type', expect.anything());
});

it('records and propagates a metadata lookup failure', async () => {
  const failure = new Error('Package lookup failed');
  await expect(resolveMetadata(() => { throw failure; })).rejects.toBe(failure);
  expect(metadataSpan.recordException).toHaveBeenCalledWith(failure);
  expect(metadataSpan.setErrorStatus).toHaveBeenCalledWith(failure.message);
});
