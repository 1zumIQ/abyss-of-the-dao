import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { afterEach, expect, it, vi } from 'vitest';

import { readDraftImage } from './asset-preview';

const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
const asset = {
  mimeType: 'image/webp' as const,
  path: 'images/cover.webp',
  previewTarget: {
    kind: 'draft_asset' as const,
    draftId: '01890d57-02d8-7cc1-98a1-123456789a01',
    assetId: '01890d57-02d8-7cc1-98a1-123456789a02',
    contentVersion: 'a'.repeat(64),
  },
} satisfies Parameters<typeof readDraftImage>[0];

afterEach(() => { vi.unstubAllGlobals(); });

it('reads the image as a file under its own name', async () => {
  vi.stubGlobal('fetch', async () => new Response('bytes', { headers: { 'Content-Type': 'image/webp' } }));

  const file = await readDraftImage(asset);

  expect([file.name, file.type, await file.text()]).toEqual(['cover.webp', 'image/webp', 'bytes']);
});

it('checks an older unpartitioned cached preview again before attaching it under another account', async () => {
  const cached = new Response('old image', { headers: { 'Cache-Control': 'private, max-age=31536000, immutable' } });
  vi.stubGlobal('fetch', async (_path: string, options: RequestInit) => (
    options.cache === 'reload' ? new Response(null, { status: 403 }) : cached
  ));

  await expect(readDraftImage(asset)).rejects.toMatchObject({ reason: 'http-status', status: 403 });
});

it('keeps the failure reference and wait of a refused read', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, {
    status: 503,
    headers: { [FAILURE_ID_HEADER]: failureId, 'Retry-After': '3' },
  }));

  await expect(readDraftImage(asset)).rejects.toMatchObject({
    reason: 'http-status', status: 503, failureId, retryAfterMilliseconds: 3_000,
  });
});

it('names a body that was cut off, with its cause', async () => {
  const cause = new TypeError('terminated');
  const response = new Response('bytes');
  vi.spyOn(response, 'blob').mockRejectedValue(cause);
  vi.stubGlobal('fetch', async () => response);

  await expect(readDraftImage(asset)).rejects.toMatchObject({ reason: 'response-interrupted', cause });
});
