import { deepFreeze, type ReadonlyData } from '@daoyuan/schema/deep-freeze';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/domain/dymod/identity-contracts';
import { packageIdSchemaV1, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_CONTENT_LIMITS,
  workshopContentKeywordsSchema,
} from '@daoyuan/domain/dymod/content-text';
import { WORKSHOP_ENTITY_ENTRY_KINDS } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits as compareText } from '@daoyuan/schema/text';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION = 1 as const;

const canonicalHttpOriginSchema = z.string()
  .min(1)
  .max(2_048)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
        && parsed.username === ''
        && parsed.password === ''
        && parsed.pathname === '/'
        && parsed.search === ''
        && parsed.hash === ''
        && parsed.origin === value;
    } catch {
      return false;
    }
  }, 'Expected one canonical HTTP(S) origin');

export const workshopEntryIndexEntrySchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  packageDisplayName: workshopDymodPackageDisplayNameSchemaV1,
  version: workshopDymodVersionSchemaV1,
  entryId: entryIdSchema,
  kind: z.enum(WORKSHOP_ENTITY_ENTRY_KINDS),
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  // Installed entries carry the same keyword constraints as their source.
  primaryKeys: workshopContentKeywordsSchema,
});

export function compareWorkshopEntryIdentity(
  left: Pick<WorkshopEntryIndexEntryV1, 'packageId' | 'version' | 'entryId'>,
  right: Pick<WorkshopEntryIndexEntryV1, 'packageId' | 'version' | 'entryId'>,
): number {
  return compareText(left.packageId, right.packageId)
    || compareText(left.version, right.version)
    || compareText(left.entryId, right.entryId);
}

export const workshopEntryIndexDataSchemaV1 = z.object({
  revision: z.number().int().positive().safe(),
  workshopOrigin: canonicalHttpOriginSchema,
  entries: z.array(workshopEntryIndexEntrySchemaV1)
    .max(WORKSHOP_CONTENT_LIMITS.entries),
}).superRefine((data, context) => {
  let previous: WorkshopEntryIndexEntryV1 | undefined;

  data.entries.forEach((entry, index) => {
    if (previous && compareWorkshopEntryIdentity(previous, entry) >= 0) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index],
        message: 'Workshop entry identities must be unique and sorted',
      });
    }

    previous = entry;
  });
});

export const workshopEntryIndexCodecV1 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION,
  dataSchema: workshopEntryIndexDataSchemaV1,
});

export type WorkshopEntryIndexEnvelopeV1 = ReadonlyData<ReturnType<typeof workshopEntryIndexCodecV1.encode>>;
export type WorkshopEntryIndexDataV1 = WorkshopEntryIndexEnvelopeV1['data'];
export type WorkshopEntryIndexEntryV1 = WorkshopEntryIndexDataV1['entries'][number];

/** Project only public fields. Callers can supply host records with additional private state. */
export function createWorkshopEntryIndexV1(input: WorkshopEntryIndexDataV1): WorkshopEntryIndexEnvelopeV1 {
  const entries = input.entries.map(({ packageId, packageDisplayName, version, entryId, kind, displayName, primaryKeys }) => ({
    packageId, packageDisplayName, version, entryId, kind, displayName, primaryKeys: [...primaryKeys],
  }));
  return deepFreeze(workshopEntryIndexCodecV1.encode({
    revision: input.revision,
    workshopOrigin: input.workshopOrigin,
    entries: entries.sort(compareWorkshopEntryIdentity),
  }));
}

/** Window event a Tavern Host dispatches after its installed entry index changes. */
export const WORKSHOP_ENTRY_INDEX_STATE_EVENT =
  'daoyuan:workshop-entry-index-state' as const;
