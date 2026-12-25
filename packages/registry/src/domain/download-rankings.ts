import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { registrySha256Schema } from '@daoyuan/domain/registry/authority';

const DownloadRankingSchemaVersion = 1 as const;
export const PackageDownloadCountsMaxItems = 60 as const;
export const DownloadRankingMaxPageSize = 100 as const;

const downloadCountSchemaV1 = z.number().int().nonnegative().safe();

export const registryDownloadRankingsApiPath =
  '/workshop/api/registry/downloads/rankings' as const;

export const registryPackageDownloadCountsApiPath =
  '/workshop/api/registry/downloads/counts' as const;

const packageDownloadCountItemShapeV1 = {
  packageId: packageIdSchemaV1,
  downloadCount: downloadCountSchemaV1,
};

const packageDownloadCountItemSchemaV1 = z.object(
  packageDownloadCountItemShapeV1,
);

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

const downloadRankingItemSchemaV1 = z.object({
  rank: z.number().int().positive().safe(),
  ...packageDownloadCountItemShapeV1,
});

export const downloadRankingPageDataSchemaV1 = z.object({
  asOf: z.iso.datetime({ offset: true }),
  pn: z.number().int().positive().safe(),
  ps: z.number().int().positive().max(DownloadRankingMaxPageSize).safe(),
  totalItems: z.number().int().nonnegative().safe(),
  items: z.array(downloadRankingItemSchemaV1).max(DownloadRankingMaxPageSize),
});

export const downloadRankingPageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: downloadRankingPageDataSchemaV1,
});

export const packageDownloadCountDataSchemaV1 = z.object({
  asOf: z.iso.datetime({ offset: true }),
  ...packageDownloadCountItemShapeV1,
});

export const packageDownloadCountsDataSchemaV1 = z.object({
  asOf: z.iso.datetime({ offset: true }),
  items: z.array(packageDownloadCountItemSchemaV1)
    .max(PackageDownloadCountsMaxItems),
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

export const packageDownloadCountsCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: packageDownloadCountsDataSchemaV1,
});
export const packageDownloadCountsEnvelopeSchemaV1 = packageDownloadCountsCodec.currentSchema;

export const packageDownloadCountCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: DownloadRankingSchemaVersion,
  dataSchema: packageDownloadCountDataSchemaV1,
});

const downloadRankingSnapshotDataSchemaV2 = z.object({
  asOf: z.iso.datetime({ offset: true }),
  registryIdentity: registrySha256Schema,
  rankedPackageIds: z.array(packageIdSchemaV1),
  visiblePackageCounts: z.record(packageIdSchemaV1, downloadCountSchemaV1),
}).superRefine((snapshot, context) => {
  let previousId: string | undefined;
  let previousCount: number | undefined;
  snapshot.rankedPackageIds.forEach((packageId, index) => {
    const count = snapshot.visiblePackageCounts[packageId];
    if (count === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['rankedPackageIds', index],
        message: 'Ranked packages must have a visible download count',
      });
    } else if (
      previousId !== undefined && previousCount !== undefined
      && (previousCount < count || (previousCount === count && previousId >= packageId))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['rankedPackageIds', index],
        message: 'Download rankings must use count-descending packageId-ascending order',
      });
    }
    previousId = packageId;
    previousCount = count;
  });
});

export const downloadRankingSnapshotCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: downloadRankingSnapshotDataSchemaV2,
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
export type DownloadRankingSnapshotDataV2 = z.infer<
  typeof downloadRankingSnapshotDataSchemaV2
>;
