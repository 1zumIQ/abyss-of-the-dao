import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import {
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseLineage,
} from './projections';

describe('Package Release projection driver values', () => {
  it('decodes PostgreSQL bigint byte lengths as numbers', async () => {
    const client = new Client();
    vi.spyOn(client, 'query')
      .mockResolvedValueOnce({ rows: [['6424']] } as never)
      .mockResolvedValueOnce({ rows: [['2048']] } as never);
    const database = drizzle({ client });

    await expect(database.select({
      byteLength: workshopPackageReleaseLineage.artifactByteLength,
    }).from(workshopPackageReleaseLineage)).resolves.toEqual([{ byteLength: 6424 }]);
    await expect(database.select({
      byteLength: workshopPackageReleaseAssetLineage.byteLength,
    }).from(workshopPackageReleaseAssetLineage)).resolves.toEqual([{ byteLength: 2048 }]);
  });
});
