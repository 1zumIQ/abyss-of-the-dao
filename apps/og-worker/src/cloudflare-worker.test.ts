import { afterEach, expect, it, vi } from 'vitest';

import { SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';

import worker, { type OgWorkerEnvironment } from './cloudflare-worker';

// The renderer's WASM does not load here, and a HEAD request draws nothing.
vi.mock('@vercel/og', () => ({ ImageResponse: class {} }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('records a damaged share once while its isolate keeps answering it', async () => {
  const commands: unknown[] = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const command = JSON.parse(String(init?.body)) as unknown[];
    commands.push(command);
    // A pipeline is an array of commands and is answered with an array.
    return Response.json(Array.isArray(command[0]) ? command.map(() => ({ result: 'damaged' })) : { result: 'damaged' });
  });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('caches', { default: {} });
  const records: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((record: unknown) => { records.push(String(record)); });
  const environment = {
    SHARE_IMAGE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    CF_VERSION_METADATA: { id: 'version-1' },
    DAOYUAN_FONT_ORIGIN: 'https://fonts.example',
    KV_REST_API_URL: 'https://redis.example',
    KV_REST_API_TOKEN: 'token',
  } as unknown as OgWorkerEnvironment;
  const ask = () => worker.fetch(
    new Request(`https://site.example${SHARE_OG_IMAGE_PATH}?share=abcdefghijkl`, { method: 'HEAD' }) as Parameters<typeof worker.fetch>[0],
    environment,
    {} as ExecutionContext,
  );

  const answers = await Promise.all([ask(), ask()]);
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(records.filter((record) => record.includes('og_share_unreadable'))).toHaveLength(1);
  // One command per request: the isolate's client must not join them into a pipeline.
  expect(commands).toEqual([['get', 'share:abcdefghijkl'], ['get', 'share:abcdefghijkl']]);
});
