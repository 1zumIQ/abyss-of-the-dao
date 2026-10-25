import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/domain/dymod/identity-contracts';
import {
  WORKSHOP_CONTENT_LIMITS,
  workshopContentKeywordsSchema,
} from '@daoyuan/domain/dymod/content-text';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION = 1 as const;
const WORKSHOP_PAGE_ROOT = '/workshop' as const;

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
  packageId: workshopDymodPackageIdSchemaV1,
  packageDisplayName: workshopDymodPackageDisplayNameSchemaV1,
  version: workshopDymodVersionSchemaV1,
  entryId: workshopDymodEntryIdSchemaV1,
  kind: z.enum(['character', 'worldbook']),
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  // Installed entries carry the same keyword constraints as their source.
  primaryKeys: workshopContentKeywordsSchema,
});

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareEntryIdentity(
  left: Pick<WorkshopEntryIndexEntryV1, 'packageId' | 'version' | 'entryId'>,
  right: Pick<WorkshopEntryIndexEntryV1, 'packageId' | 'version' | 'entryId'>,
): number {
  return compareText(left.packageId, right.packageId)
    || compareText(left.version, right.version)
    || compareText(left.entryId, right.entryId);
}

/**
 * Next page params may retain one canonical percent-encoded dynamic segment.
 * Accept already-decoded values or decode exactly one canonical layer.
 */
export function decodeCanonicalWorkshopRouteSegment(
  value: string,
): string | null {
  if (!value.includes('%')) return value;
  try {
    const decoded = decodeURIComponent(value);
    return encodeURIComponent(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

export function workshopPackagePagePath(rawPackageId: string): string {
  const packageId = workshopDymodPackageIdSchemaV1.parse(rawPackageId);
  return `${WORKSHOP_PAGE_ROOT}/packages/${encodeSegment(packageId)}`;
}

export function workshopExactReleasePagePath(
  rawPackageId: string,
  rawVersion: string,
): string {
  const version = workshopDymodVersionSchemaV1.parse(rawVersion);
  return `${workshopPackagePagePath(rawPackageId)}/releases/${encodeSegment(version)}`;
}

export function workshopModalEntryEmbedPath(
  rawPackageId: string,
  rawVersion: string,
  rawEntryId: string,
): string {
  const packageId = workshopDymodPackageIdSchemaV1.parse(rawPackageId);
  const version = workshopDymodVersionSchemaV1.parse(rawVersion);
  const entryId = workshopDymodEntryIdSchemaV1.parse(rawEntryId);
  return `${WORKSHOP_PAGE_ROOT}/embed/packages/${encodeSegment(packageId)}`
    + `/releases/${encodeSegment(version)}/entries/${encodeSegment(entryId)}`;
}

export const workshopEntryIndexDataSchemaV1 = z.object({
  revision: z.number().int().positive().safe(),
  workshopOrigin: canonicalHttpOriginSchema,
  entries: z.array(workshopEntryIndexEntrySchemaV1)
    .max(WORKSHOP_CONTENT_LIMITS.entries),
}).superRefine((data, context) => {
  let previous: WorkshopEntryIndexEntryV1 | undefined;

  data.entries.forEach((entry, index) => {
    if (previous && compareEntryIdentity(previous, entry) >= 0) {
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

export type WorkshopEntryIndexEntryV1 = Readonly<
  Omit<z.infer<typeof workshopEntryIndexEntrySchemaV1>, 'primaryKeys'>
  & { primaryKeys: readonly string[] }
>;
export type WorkshopEntryIndexDataV1 = Readonly<{
  revision: number;
  workshopOrigin: string;
  entries: readonly WorkshopEntryIndexEntryV1[];
}>;
export type WorkshopEntryIndexEnvelopeV1 = Readonly<{
  schemaVersion: typeof WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION;
  data: WorkshopEntryIndexDataV1;
}>;

function deepFreeze<Value>(value: Value): Value {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/** Materialize the immutable public snapshot once from a verified entity scan. */
export function createWorkshopEntryIndexV1(input: Readonly<{
  revision: number;
  workshopOrigin: string;
  entries: readonly WorkshopEntryIndexEntryV1[];
}>): WorkshopEntryIndexEnvelopeV1 {
  const envelope = workshopEntryIndexCodecV1.encode({
    revision: input.revision,
    workshopOrigin: input.workshopOrigin,
    entries: input.entries
      .map(({ primaryKeys, ...entry }) => ({
        ...entry,
        primaryKeys: [...primaryKeys],
      }))
      .sort(compareEntryIdentity),
  });
  return deepFreeze(envelope);
}

/** Window event a Tavern Host dispatches after its installed entry index changes. */
export const WORKSHOP_ENTRY_INDEX_STATE_EVENT =
  'daoyuan:workshop-entry-index-state' as const;
