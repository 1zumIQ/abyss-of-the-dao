import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageIdSchemaV1 } from '@/modules/resolution/domain';

export const DownloadRankingSchemaVersion = 1 as const;

export const downloadCountSchemaV1 = z.number().int().nonnegative().safe();

export const registryDownloadRankingsApiPath =
  '/workshop/api/registry/downloads/rankings' as const;

export function registryPackageDownloadCountApiPath(packageId: string): string {
  return `/workshop/api/registry/packages/${
    encodeURIComponent(packageIdSchemaV1.parse(packageId))
  }/downloads`;
}

export const downloadRankingItemSchemaV1 = z.strictObject({
  rank: z.number().int().positive().safe(),
  packageId: packageIdSchemaV1,
  downloadCount: downloadCountSchemaV1,
});

export const downloadRankingPageDataSchemaV1 = z.strictObject({
  asOf: z.iso.datetime({ offset: true }),
  pn: z.number().int().positive().safe(),
  ps: z.number().int().positive().max(100).safe(),
  totalItems: z.number().int().nonnegative().safe(),
  items: z.array(downloadRankingItemSchemaV1).max(100),
});

export const downloadRankingPageEnvelopeSchemaV1 = createEnvelopeSchema(
  DownloadRankingSchemaVersion,
  downloadRankingPageDataSchemaV1,
);

export const downloadRankingPageCodec = createVersionedEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: downloadRankingPageDataSchemaV1,
  persistedSchema: downloadRankingPageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const packageDownloadCountDataSchemaV1 = z.strictObject({
  asOf: z.iso.datetime({ offset: true }),
  packageId: packageIdSchemaV1,
  downloadCount: downloadCountSchemaV1,
});

export const packageDownloadCountEnvelopeSchemaV1 = createEnvelopeSchema(
  DownloadRankingSchemaVersion,
  packageDownloadCountDataSchemaV1,
);

export const packageDownloadCountCodec = createVersionedEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: packageDownloadCountDataSchemaV1,
  persistedSchema: packageDownloadCountEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const downloadRankingSnapshotDataSchemaV1 = z.strictObject({
  asOf: z.iso.datetime({ offset: true }),
  registryIdentity: z.string().regex(/^[0-9a-f]{64}$/u),
  rankedItems: z.array(z.strictObject({
    packageId: packageIdSchemaV1,
    downloadCount: downloadCountSchemaV1,
  })),
  visiblePackageCounts: z.record(packageIdSchemaV1, downloadCountSchemaV1),
}).superRefine((snapshot, context) => {
  const rankedIds = new Set<string>();
  snapshot.rankedItems.forEach((item, index) => {
    if (rankedIds.has(item.packageId)) {
      context.addIssue({
        code: 'custom',
        path: ['rankedItems', index, 'packageId'],
        message: 'Download ranking packages must be unique',
      });
    }
    rankedIds.add(item.packageId);
    if (index > 0) {
      const previous = snapshot.rankedItems[index - 1]!;
      if (
        previous.downloadCount < item.downloadCount
        || (
          previous.downloadCount === item.downloadCount
          && previous.packageId >= item.packageId
        )
      ) {
        context.addIssue({
          code: 'custom',
          path: ['rankedItems', index],
          message: 'Download rankings must use count-descending packageId-ascending order',
        });
      }
    }
  });
  for (const item of snapshot.rankedItems) {
    if (snapshot.visiblePackageCounts[item.packageId] !== item.downloadCount) {
      context.addIssue({
        code: 'custom',
        path: ['visiblePackageCounts', item.packageId],
        message: 'Ranking and visible package count projections must agree',
      });
    }
  }
});

export const downloadRankingSnapshotEnvelopeSchemaV1 = createEnvelopeSchema(
  DownloadRankingSchemaVersion,
  downloadRankingSnapshotDataSchemaV1,
);

export const downloadRankingSnapshotCodec = createVersionedEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: downloadRankingSnapshotDataSchemaV1,
  persistedSchema: downloadRankingSnapshotEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type DownloadRankingPageDataV1 = z.infer<
  typeof downloadRankingPageDataSchemaV1
>;
export type PackageDownloadCountDataV1 = z.infer<
  typeof packageDownloadCountDataSchemaV1
>;
export type DownloadRankingSnapshotDataV1 = z.infer<
  typeof downloadRankingSnapshotDataSchemaV1
>;
