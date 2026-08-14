import { describe, expect, it } from 'vitest';

import { readWorkshopRebaselineCloudflareBucketInventory } from './rebaseline-cloudflare';

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Workshop rebaseline Cloudflare R2 inventory', () => {
  it('accepts a complete single-page response without result_info', async () => {
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => jsonResponse({
        success: true,
        result: [{ key: 'packages/a', size: 3 }],
      }),
    );

    expect(inventory).toMatchObject({
      objectCount: 1,
      totalBytes: 3,
      objects: [{ key: 'packages/a', size: 3 }],
    });
  });

  it('follows every cursor and returns a stable sorted inventory', async () => {
    const observedUrls: string[] = [];
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async (input) => {
        const url = new URL(input.toString());
        observedUrls.push(url.toString());
        if (url.searchParams.get('cursor') === null) {
          return jsonResponse({
            success: true,
            result: [{ key: 'packages/z', size: 7 }],
            result_info: { is_truncated: true, cursor: 'next-page' },
          });
        }
        return jsonResponse({
          success: true,
          result: [
            { key: 'packages/b', size: 5 },
            { key: 'packages/a', size: 3 },
          ],
          result_info: { is_truncated: false },
        });
      },
    );

    expect(observedUrls).toEqual([
      expect.stringContaining('per_page=1000'),
      expect.stringContaining('cursor=next-page'),
    ]);
    expect(inventory).toEqual({
      name: 'daoyuan-workshop-preview-public',
      objectCount: 3,
      totalBytes: 15,
      inventorySha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      objects: [
        { key: 'packages/a', size: 3 },
        { key: 'packages/b', size: 5 },
        { key: 'packages/z', size: 7 },
      ],
    });
  });

  it('rejects duplicate keys across pages instead of authorizing ambiguity', async () => {
    await expect(readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-private',
      async (input) => {
        const cursor = new URL(input.toString()).searchParams.get('cursor');
        return jsonResponse({
          success: true,
          result: [{ key: 'quarantine/item', size: 1 }],
          result_info: cursor === null
            ? { is_truncated: true, cursor: 'again' }
            : { is_truncated: false },
        });
      },
    )).rejects.toThrow(
      'Workshop Cloudflare R2 inventory contains a duplicate key',
    );
  });
});
