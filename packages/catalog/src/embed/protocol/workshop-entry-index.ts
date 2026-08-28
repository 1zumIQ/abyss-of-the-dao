import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_ENTRY_INDEX_MAX_ENTRIES = 4_096 as const;
export const WORKSHOP_ENTRY_INDEX_MAX_PRIMARY_KEYS = 256 as const;
export const WORKSHOP_ENTRY_INDEX_MAX_PRIMARY_KEY_LENGTH = 4_096 as const;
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

const workshopEntryIndexSourceEntrySchemaV1 = z.strictObject({
  packageId: workshopDymodPackageIdSchemaV1,
  packageDisplayName: workshopDymodPackageDisplayNameSchemaV1,
  version: workshopDymodVersionSchemaV1,
  entryId: workshopDymodEntryIdSchemaV1,
  kind: z.enum(['character', 'worldbook']),
  displayName: workshopDymodEntityDisplayNameSchemaV1,
  primaryKeys: z.array(
    z.string().max(WORKSHOP_ENTRY_INDEX_MAX_PRIMARY_KEY_LENGTH),
  ).max(WORKSHOP_ENTRY_INDEX_MAX_PRIMARY_KEYS),
});

export const workshopEntryIndexEntrySchemaV1 =
  workshopEntryIndexSourceEntrySchemaV1.extend({
    href: z.string().min(1).max(2_048),
    embedHref: z.string().min(1).max(2_048),
  });

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareEntryIdentity(
  left: Pick<WorkshopEntryIndexSourceEntryV1, 'packageId' | 'version' | 'entryId'>,
  right: Pick<WorkshopEntryIndexSourceEntryV1, 'packageId' | 'version' | 'entryId'>,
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

export const workshopEntryIndexDataSchemaV1 = z.strictObject({
  revision: z.number().int().positive().safe(),
  workshopOrigin: canonicalHttpOriginSchema,
  entries: z.array(workshopEntryIndexEntrySchemaV1)
    .max(WORKSHOP_ENTRY_INDEX_MAX_ENTRIES),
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

    const expectedHref = data.workshopOrigin
      + workshopExactReleasePagePath(entry.packageId, entry.version);
    if (entry.href !== expectedHref) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'href'],
        message: 'Expected the canonical Workshop exact release URL',
      });
    }

    const expectedEmbedHref = data.workshopOrigin
      + workshopModalEntryEmbedPath(
        entry.packageId,
        entry.version,
        entry.entryId,
      );
    if (entry.embedHref !== expectedEmbedHref) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'embedHref'],
        message: 'Expected the canonical Workshop modal entry URL',
      });
    }

    previous = entry;
  });
});

export const workshopEntryIndexCodecV1 = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_ENTRY_INDEX_SCHEMA_VERSION,
  dataSchema: workshopEntryIndexDataSchemaV1,
});

export type WorkshopEntryIndexSourceEntryV1 = Readonly<
  Omit<z.infer<typeof workshopEntryIndexSourceEntrySchemaV1>, 'primaryKeys'>
  & { primaryKeys: readonly string[] }
>;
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
  entries: readonly WorkshopEntryIndexSourceEntryV1[];
}>): WorkshopEntryIndexEnvelopeV1 {
  const workshopOrigin = canonicalHttpOriginSchema.parse(input.workshopOrigin);
  const sourceEntries = input.entries.map((entry) => (
    workshopEntryIndexSourceEntrySchemaV1.parse({
      packageId: entry.packageId,
      packageDisplayName: entry.packageDisplayName,
      version: entry.version,
      entryId: entry.entryId,
      kind: entry.kind,
      displayName: entry.displayName,
      primaryKeys: entry.primaryKeys,
    })
  ));
  sourceEntries.sort(compareEntryIdentity);

  const envelope = workshopEntryIndexCodecV1.encode({
    revision: input.revision,
    workshopOrigin,
    entries: sourceEntries.map((entry) => Object.freeze({
      ...entry,
      href: workshopOrigin
        + workshopExactReleasePagePath(entry.packageId, entry.version),
      embedHref: workshopOrigin
        + workshopModalEntryEmbedPath(entry.packageId, entry.version, entry.entryId),
    })),
  });
  return deepFreeze(envelope);
}
