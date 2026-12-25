import { characterRecordSchema } from '@daoyuan/content/character/domain/contracts';
import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/** Current-only asset version shared by Wiki static files and Workshop RSC projections. */
export const MODAL_ASSET_SCHEMA_VERSION = 4 as const;

const publishedVersionSchema = z.enum(PUBLISHED_VERSION_KEYS);

function addWikiAvailabilityIssues(
  value: { sourceVersion: VersionKey; versionsWithCharacter: VersionKey[] },
  context: z.RefinementCtx,
): void {
  if (!value.versionsWithCharacter.includes(value.sourceVersion)) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Wiki modal character availability must include its source version',
    });
  }
  if (new Set(value.versionsWithCharacter).size !== value.versionsWithCharacter.length) {
    context.addIssue({
      code: 'custom',
      path: ['versionsWithCharacter'],
      message: 'Wiki modal character availability must be unique',
    });
  }
}

export const wikiModalAssetDataSchemaV4 = z.object({
  type: z.literal('wiki'),
  sourceVersion: publishedVersionSchema,
  character: characterRecordSchema,
  versionsWithCharacter: z.array(publishedVersionSchema).max(
    PUBLISHED_VERSION_KEYS.length,
  ),
}).superRefine(addWikiAvailabilityIssues);

/** Strict branch decoder for Wiki's sourceVersion-bound immutable asset reader. */
export const wikiModalAssetCodecV4 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: MODAL_ASSET_SCHEMA_VERSION,
  dataSchema: wikiModalAssetDataSchemaV4,
});

export type WikiModalAssetDataV4 = z.infer<typeof wikiModalAssetDataSchemaV4>;
