import { describe, expect, it, vi } from 'vitest';

const getCardManifest = vi.hoisted(
  () => vi.fn<(request: Request) => Promise<Response>>(),
);

vi.mock('./_lib/runtime-handlers', () => ({
  workshopCardManifestAdminHttpHandlers: { getCardManifest },
}));

import * as cardManifestRoute from './route';

describe('Workshop Card manifest admin route wiring', () => {
  it('delegates the request and returns the adapter Response unchanged', async () => {
    const request = new Request(
      'https://daoyuan.example/workshop/api/admin/card-manifests?packageId=card:test',
    );
    const response = Response.json({
      schemaVersion: 1,
      data: { packageId: 'card:test' },
    });
    getCardManifest.mockResolvedValueOnce(response);

    await expect(cardManifestRoute.GET(request)).resolves.toBe(response);
    expect(getCardManifest).toHaveBeenCalledExactlyOnceWith(request);
    expect(cardManifestRoute.runtime).toBe('nodejs');
    expect(cardManifestRoute.dynamic).toBe('force-dynamic');
  });
});
