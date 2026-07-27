import { describe, expect, it, vi } from 'vitest';

const deleteCover = vi.hoisted(
  () => vi.fn<
    (
      request: Request,
      params: Promise<Readonly<{ draftId: string }>>,
    ) => Promise<Response>
  >(),
);

vi.mock('./asset-runtime-handlers', () => ({
  workshopDraftAssetHttpHandlers: { deleteCover },
}));

import * as coverRoute from '../[draftId]/cover/route';

describe('Workshop Draft cover route wiring', () => {
  it('forwards the exact mutation request and params to the asset adapter', async () => {
    const draftId = '0198a111-2222-7333-8444-555555555551';
    const request = new Request(
      `https://daoyuan.example/workshop/api/drafts/${draftId}/cover`,
      { method: 'DELETE' },
    );
    const params = Promise.resolve({ draftId });
    const response = Response.json({
      schemaVersion: 1,
      data: { draftId, cover: null },
    });
    deleteCover.mockResolvedValueOnce(response);

    await expect(coverRoute.DELETE(request, { params })).resolves.toBe(response);
    expect(deleteCover).toHaveBeenCalledExactlyOnceWith(request, params);
    expect(coverRoute.runtime).toBe('nodejs');
    expect(coverRoute.dynamic).toBe('force-dynamic');
  });
});
