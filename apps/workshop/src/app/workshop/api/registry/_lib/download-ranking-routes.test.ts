import { describe, expect, it, vi } from 'vitest';

const downloadRankingHandlers = vi.hoisted(() => ({
  packageCount: vi.fn(),
  rankings: vi.fn(),
}));

vi.mock('./download-ranking-runtime-handler', () => ({
  workshopDownloadRankingRuntimeHandlers: downloadRankingHandlers,
}));

import * as rankingsRoute from '../downloads/rankings/route';
import * as packageDownloadsRoute from '../packages/[packageId]/downloads/route';

describe('Workshop download ranking route wiring', () => {
  it.each(['GET', 'HEAD'] as const)(
    'delegates ranking %s and returns the adapter Response unchanged',
    async (method) => {
      const request = new Request(
        'https://daoyuan.example/workshop/api/registry/downloads/rankings?limit=20',
        { method },
      );
      const response = Response.json({
        schemaVersion: 1,
        data: { items: [] },
      });
      downloadRankingHandlers.rankings.mockResolvedValueOnce(response);

      await expect(rankingsRoute[method](request)).resolves.toBe(response);
      expect(downloadRankingHandlers.rankings)
        .toHaveBeenCalledExactlyOnceWith(request);
    },
  );

  it.each(['GET', 'HEAD'] as const)(
    'delegates package-count %s with the unresolved route params',
    async (method) => {
      const packageId = 'mod:example.publisher';
      const request = new Request(
        `https://daoyuan.example/workshop/api/registry/packages/${packageId}/downloads`,
        { method },
      );
      const params = Promise.resolve({ packageId });
      const response = Response.json({
        schemaVersion: 1,
        data: { packageId, downloads: 42 },
      });
      downloadRankingHandlers.packageCount.mockResolvedValueOnce(response);

      await expect(packageDownloadsRoute[method](request, { params }))
        .resolves.toBe(response);
      expect(downloadRankingHandlers.packageCount)
        .toHaveBeenCalledExactlyOnceWith(request, params);
    },
  );

  it('keeps both routes on the dynamic Node runtime', () => {
    for (const route of [rankingsRoute, packageDownloadsRoute]) {
      expect(route.runtime).toBe('nodejs');
      expect(route.dynamic).toBe('force-dynamic');
    }
  });
});
