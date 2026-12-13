import { afterEach, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import images, { WIKI_RELEASE_IMAGES_PATH } from './images';
import { runPromise } from '@daoyuan/effect-kit/run';

const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'test-operator-token-0123456789abcdef', HOME: '/nonexistent' };
const packageId = 'dlc:daoyuan.example';
const image = {
  url: 'https://objects.example/a.webp',
  theme: '夜行',
  tags: [],
  width: 600,
  height: 900,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
  og: { url: 'https://objects.example/a.og-512w-q88.jpg', width: 512, height: 768 },
};

/** A Workshop that holds `missing` underived images and derives `batch` of them per applied call. */
function workshop(missing: number, batch: number) {
  const calls: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (raw: string, init?: RequestInit) => {
    expect(new URL(raw).pathname).toBe(WIKI_RELEASE_IMAGES_PATH);
    expect(init?.method).toBe('POST');
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const created = body.data.apply ? Math.min(batch, missing) : 0;
    missing -= created;
    return Response.json({
      schemaVersion: 1,
      data: {
        packageId, version: '1.0.0', imageCount: 5, created, reused: 0, pending: missing,
        entries: [{ entryId: 'entry_a', kind: 'character', externalImageCount: 1, images: [image] }],
      },
    });
  }));
  return calls;
}

async function run(input: Readonly<Record<string, unknown>>) {
  const { context } = await createTestCapabilityContext({}, { environment });
  return runPromise(images.run(images.input.parse({ target: 'preview', package: packageId, version: '1.0.0', ...input }), context));
}

afterEach(() => vi.unstubAllGlobals());

it('plans with one call that writes nothing', async () => {
  const calls = workshop(5, 2);
  const result = await run({});
  expect(calls).toEqual([{ schemaVersion: 1, data: { packageId, version: '1.0.0', apply: false } }]);
  expect(result).toMatchObject({
    status: 'passed',
    data: {
      applied: false, imageCount: 5, created: 0, pending: 5,
      entries: [{ entryId: 'entry_a', externalImageCount: 1, images: [{ theme: '夜行', og: image.og }] }],
    },
  });
});

it('repeats the applied call until no image is pending', async () => {
  const calls = workshop(5, 2);
  const result = await run({ apply: true });
  expect(calls).toHaveLength(3);
  expect(result).toMatchObject({ status: 'passed', data: { applied: true, batches: 3, created: 5, pending: 0 } });
});

it('fails when the Workshop stops making progress', async () => {
  workshop(5, 0);
  await expect(run({ apply: true })).rejects.toThrow(/5 images .* stay unprepared/u);
});
