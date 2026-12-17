import type { DatasetFortuneIndex } from '@daoyuan/data/artifacts';
import type { VersionKey } from '@daoyuan/content/versioning';

import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  publishedVersionSchema,
  catalogRecordIdSchema,
  CATALOG_PROJECTION_MAX_RECORDS,
  CATALOG_PROJECTION_MAX_TEXT_LENGTH,
  addUniqueIdIssues,
  addTotalTextLengthIssue,
} from '@/shared/catalog/projection-contracts';

type DatasetFortuneRecord = DatasetFortuneIndex['fortunes'][number];

/** A fortune's card; its category's label is the category list's. */
export type FortuneSummaryRecord = Pick<DatasetFortuneRecord, 'id' | 'category' | 'name' | 'spiritRoot'>;

export type FortuneSummaryData = {
  sourceVersion: VersionKey;
  generatedAt: DatasetFortuneIndex['generatedAt'];
  descriptionsRevision: string;
  stats: DatasetFortuneIndex['stats'];
  categories: DatasetFortuneIndex['categories'];
  fortunes: FortuneSummaryRecord[];
};

export const FORTUNE_DESCRIPTIONS_SCHEMA_VERSION = 1 as const;

const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });

const fortuneDescriptionEntrySchema = z.object({
  id: catalogRecordIdSchema,
  description: z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
});
const fortuneDescriptionsDataSchema = z.object({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  descriptions: z.array(fortuneDescriptionEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
}).superRefine((value, context) => {
  addUniqueIdIssues(value.descriptions, 'descriptions', context);
  addTotalTextLengthIssue(
    value.descriptions.map((entry) => entry.description),
    'descriptions',
    context,
  );
});
export const fortuneDescriptionsCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  dataSchema: fortuneDescriptionsDataSchema,
});

export type FortuneDescriptionsData = z.infer<typeof fortuneDescriptionsDataSchema>;
