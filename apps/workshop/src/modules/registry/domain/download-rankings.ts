import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageIdSchemaV1 } from '@/modules/resolution/domain';

export const DownloadRankingSchemaVersion = 1 as const;
export const PackageDownloadCountsMaxItems = 60 as const;

export const downloadCountSchemaV1 = z.number().int().nonnegative().safe();

export const registryDownloadRankingsApiPath =
  '/workshop/api/registry/downloads/rankings' as const;

export const registryPackageDownloadCountsApiPath =
  '/workshop/api/registry/downloads/counts' as const;

export function registryPackageDownloadCountApiPath(packageId: string): string {
  return `/workshop/api/registry/packages/${
    encodeURIComponent(packageIdSchemaV1.parse(packageId))
  }/downloads`;
}

const packageDownloadCountIdsSchemaV1 = z.array(packageIdSchemaV1)
  .min(1)
  .max(PackageDownloadCountsMaxItems)
  .superRefine((packageIds, context) => {
    const seen = new Set<string>();
    packageIds.forEach((packageId, index) => {
      if (seen.has(packageId)) {
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Package download count IDs must be unique',
        });
      }
      seen.add(packageId);
    });
  });

export function registryPackageDownloadCountsApiUrl(
  rawPackageIds: readonly string[],
): string {
  const packageIds = [...packageDownloadCountIdsSchemaV1.parse(rawPackageIds)]
    .sort();
  const search = new URLSearchParams();
  for (const packageId of packageIds) search.append('packageId', packageId);
  return `${registryPackageDownloadCountsApiPath}?${search}`;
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

export const packageDownloadCountsDataSchemaV1 = z.strictObject({
  asOf: z.iso.datetime({ offset: true }),
  items: z.array(z.strictObject({
    packageId: packageIdSchemaV1,
    downloadCount: downloadCountSchemaV1,
  })).max(PackageDownloadCountsMaxItems),
}).superRefine((data, context) => {
  data.items.forEach((item, index) => {
    const previous = data.items[index - 1];
    if (previous && previous.packageId >= item.packageId) {
      context.addIssue({
        code: 'custom',
        path: ['items', index, 'packageId'],
        message: 'Package download counts must use unique ascending package IDs',
      });
    }
  });
});

export const packageDownloadCountsEnvelopeSchemaV1 = createEnvelopeSchema(
  DownloadRankingSchemaVersion,
  packageDownloadCountsDataSchemaV1,
);

export const packageDownloadCountsCodec = createVersionedEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: packageDownloadCountsDataSchemaV1,
  persistedSchema: packageDownloadCountsEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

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
export type PackageDownloadCountsDataV1 = z.infer<
  typeof packageDownloadCountsDataSchemaV1
>;
export type DownloadRankingSnapshotDataV1 = z.infer<
  typeof downloadRankingSnapshotDataSchemaV1
>;
