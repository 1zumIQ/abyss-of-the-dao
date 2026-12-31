import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { confirmEmptyRegistry } from './empty-registry';

vi.mock('../database/node-database', () => ({
  resolveWorkshopNodeDatabaseConnectionConfig: () => ({ environment: 'preview' }),
  createNodeWorkshopDatabaseSessionFactory: () => () => ({
    db: { transaction: async () => ({ durableHead: false, publishedReleases: false }) },
    close: async () => undefined,
  }),
}));

const apiToken = 'secret-token';
let answer: () => Response;

beforeEach(() => {
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'a'.repeat(32));
  vi.stubEnv('CLOUDFLARE_API_TOKEN', apiToken);
  vi.stubGlobal('fetch', vi.fn(async () => answer()));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('accepts a Registry with no history and no private pointer', async () => {
  answer = () => Response.json({ success: true, errors: [], result: [] });
  await expect(confirmEmptyRegistry('preview')).resolves.toBeUndefined();
});

it('refuses a Registry whose private pointer exists', async () => {
  answer = () => Response.json({ success: true, errors: [], result: [{ key: 'current' }] });
  await expect(confirmEmptyRegistry('preview')).rejects.toThrow('existing-history migration');
});

it.each([
  ['a refusal', () => Response.json(
    { success: false, errors: [{ code: 10000, message: 'Authentication error' }] },
    { status: 403, headers: { 'cf-ray': '0123456789abcdef-NRT' } },
  ), /HTTP 403: 10000: Authentication error.*0123456789abcdef-NRT/u],
  ['a page that is not JSON', () => new Response('<html>', { status: 502 }), /HTTP 502, unexpected response body/u],
  ['a listing without results', () => Response.json({ success: true, errors: [] }), /./u],
] as const)('fails with what Cloudflare said about %s, and never with the token', async (_case, respond, message) => {
  answer = respond;
  const failure = await confirmEmptyRegistry('preview').then(() => undefined, (error: unknown) => String(error));
  expect(failure).toMatch(message);
  expect(failure).not.toContain(apiToken);
});
