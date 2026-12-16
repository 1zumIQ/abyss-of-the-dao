import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { matchesCanonicalJsonText, safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernPlanSourcePackageV2,
  type WorkshopTavernPlanTargetPackageV2,
  type WorkshopTavernRegistryIdentityV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';
import {
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import {
  workshopDymodEntrySchema,
  type WorkshopDymodManifestWire,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import {
  workshopDymodVerificationFailure,
  type WorkshopDymodVerificationStage,
} from './errors';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  isWorkshopInstallableEntry,
  workshopReleaseInventoryEntryIds,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { DymodArchiveContentFile } from '../dymod-archive/zip/read';
import {
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/snapshot-limits';
import type * as Effect from 'effect/Effect';

const decoder = new TextDecoder('utf-8', { fatal: true });

// Verified material feeds installation, so it holds only the entries the host installs.
type WorkshopDymodReleaseEntry = WorkshopInstallableEntry<WorkshopReleaseDocument['entries'][string]>;
export type WorkshopTavernVerifiedPlanSelection = Readonly<{
  source: WorkshopTavernPlanSourcePackageV2 | null;
  target: WorkshopTavernPlanTargetPackageV2 | null;
}>;

type VerifiedReleaseEntry<Entry extends WorkshopDymodReleaseEntry> = Entry extends unknown
  ? Readonly<{
      entryId: string;
      kind: Entry['type'];
      defaultEnabled: boolean;
      content: Entry['content'];
    }>
  : never;

export type WorkshopDymodVerifiedReleaseEntry = VerifiedReleaseEntry<WorkshopDymodReleaseEntry>;

export type WorkshopDymodVerifiedRegistryRelease = WorkshopTavernReleaseIdentityV1;

export type WorkshopDymodVerifiedRegistryAuthority = Readonly<{
  identity: WorkshopTavernRegistryIdentityV1;
  validFromEpochMilliseconds: number;
  expiresAtEpochMilliseconds: number;
  releases: readonly WorkshopDymodVerifiedRegistryRelease[];
}>;

export type WorkshopDymodVerifiedReleaseMaterial = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  package: WorkshopReleaseDocument['package'];
  entries: readonly WorkshopDymodVerifiedReleaseEntry[];
}>;

export type WorkshopDymodVerifiedTransport = Readonly<{
  registry: WorkshopDymodVerifiedRegistryAuthority;
  materials: readonly WorkshopDymodVerifiedReleaseMaterial[];
}>;

type TransportInput = Readonly<{
  plan: WorkshopTavernApplyPlanV2;
  registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
  artifacts: readonly WorkshopTavernArtifactTransferV1[];
}>;

export type WorkshopDymodTransportVerifier = Readonly<{
  verify(input: TransportInput): Promise<WorkshopDymodVerifiedTransport>;
  /** Only for the Controller after its frame codec has admitted the whole message. */
  verifyDecoded(input: TransportInput): Effect.Effect<WorkshopDymodVerifiedTransport, Error>;
}>;

export type WorkshopDymodTransportVerifierOptions = Readonly<{
  now?: () => number;
}>;

const registryIndexArtifactIdentitySchema = z.looseObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  byteLength: z.number().int().positive().safe(),
  mediaType: z.literal(DYMOD_ARTIFACT_MEDIA_TYPE),
});

const registryIndexReleaseDocumentIdentitySchema = z.looseObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  byteLength: z.number().int().positive()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES).safe(),
  mediaType: z.literal('application/json'),
});

const registryIndexAvailableReleaseSchema = z.looseObject({
  version: z.string().min(1).max(256),
  availability: z.enum(['available', 'yanked']),
  artifact: registryIndexArtifactIdentitySchema,
  releaseDocument: registryIndexReleaseDocumentIdentitySchema,
});

const registryIndexCompactReleaseSchema = registryIndexAvailableReleaseSchema.extend({
  availability: z.enum(['available', 'yanked']).optional(),
  artifact: registryIndexArtifactIdentitySchema.omit({ mediaType: true }),
  releaseDocument: registryIndexReleaseDocumentIdentitySchema.omit({ mediaType: true }),
});

// After the complete signed bytes pass canonical comparison, withdrawn history
// contributes only the version used for duplicate detection.
const registryIndexHistoricalReleaseSchema = z.object({
  version: registryIndexAvailableReleaseSchema.shape.version,
});

const registryIndexPackageSchema = z.looseObject({
  packageId: z.string().min(1).max(256),
  availability: z.enum(['available', 'withdrawn']),
  releases: z.array(z.unknown())
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
});

/**
 * Lossless projection of the independently signed Index fields needed to bind
 * selected apply Releases. This is deliberately not a second full Registry
 * Index semantic decoder; canonical equality below retains the complete tree.
 */
const registryIndexSelectedMembershipProjectionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  cardManifests: z.array(z.unknown()).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryIndexPackageSchema)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
});

// Installation authenticates the complete Index bytes. The opening locator
// is retained losslessly but is not interpreted by the runtime entry projector.
const registryIndexSelectedMembershipWireSchema = z.union([
  registryIndexSelectedMembershipProjectionSchema,
  registryIndexSelectedMembershipProjectionSchema.extend({ schemaVersion: z.union([z.literal(2), z.literal(3)]), openingDirectory: z.unknown() }),
  // Index v5 keeps the v4 compact release layout and adds a script count;
  // v6 adds a marker to a package-shared thumbnail. Neither changes membership.
  registryIndexSelectedMembershipProjectionSchema.extend({
    schemaVersion: z.union([z.literal(4), z.literal(5), z.literal(6)]),
    openingDirectory: z.unknown(),
    packages: z.array(registryIndexPackageSchema.extend({
      availability: z.enum(['available', 'withdrawn']).optional(),
    })).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
]);

// Dispatch valid versions directly. Invalid input retains the shipped union's precise diagnostics.
const registryMembershipByVersion = z.discriminatedUnion('schemaVersion', registryIndexSelectedMembershipWireSchema.options);
const registryMembershipReader = {
  safeParse(input: unknown) {
    const result = registryMembershipByVersion.safeParse(input);
    return result.success ? result : registryIndexSelectedMembershipWireSchema.safeParse(input);
  },
};

export type RegistryReleaseMembership = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  releaseDocumentByteLength: number;
}>;

function fail(cause?: unknown): never {
  throw workshopDymodVerificationFailure(cause);
}

function failRegistry(cause?: unknown): never {
  throw workshopDymodVerificationFailure(cause, 'registry-snapshot');
}

export const sameJson = safeCanonicalJsonEquals;

function decodeUtf8(
  bytes: Uint8Array,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw workshopDymodVerificationFailure(undefined, stage);
  }
  try {
    return decoder.decode(bytes);
  } catch (error) {
    throw workshopDymodVerificationFailure(error, stage);
  }
}

export function decodeCanonicalJson<Output>(
  bytes: Uint8Array,
  schema: Pick<z.ZodType<Output>, 'safeParse'>,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Output {
  const text = decodeUtf8(bytes, stage);
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    throw workshopDymodVerificationFailure(error, stage);
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success || !matchesCanonicalJsonText(parsed.data, text)) {
    throw workshopDymodVerificationFailure(parsed.success ? undefined : parsed.error, stage);
  }
  return parsed.data;
}

export function base64url(
  value: string,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Uint8Array {
  const bytes = decodeCanonicalBase64Url(value);
  if (bytes === null) {
    throw workshopDymodVerificationFailure(undefined, stage);
  }
  return bytes;
}


export type RegistryDescriptor = z.infer<
  typeof registrySnapshotDescriptorWireSchemaV1
>;

export function decodeRegistryIndex(bytes: Uint8Array) {
  return decodeCanonicalJson(
    bytes,
    registryMembershipReader,
    'registry-snapshot',
  );
}

export function releaseKey(release: Pick<WorkshopTavernReleaseIdentityV1, 'packageId' | 'version'>): string {
  return workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version);
}

function decodeRegistryRelease<Release extends { version: string }>(
  schema: z.ZodType<Release>,
  input: unknown,
  versions: Set<string>,
): Release {
  const parsed = schema.safeParse(input);
  if (!parsed.success) failRegistry(parsed.error);
  if (versions.has(parsed.data.version)) failRegistry();
  versions.add(parsed.data.version);
  return parsed.data;
}

/** Validate the complete signed Index but retain only the releases named by this plan. */
export function selectRegistryMemberships(
  index: ReturnType<typeof decodeRegistryIndex>,
  selected: Pick<ReadonlySet<string>, 'has'>,
): ReadonlyMap<string, RegistryReleaseMembership> {
  const memberships = new Map<string, RegistryReleaseMembership>();
  const packageIds = new Set<string>();
  const available = index.schemaVersion >= 4 ? registryIndexCompactReleaseSchema : registryIndexAvailableReleaseSchema;
  let releaseCount = 0;
  for (const pkg of index.packages) {
    releaseCount += pkg.releases.length;
    if (packageIds.has(pkg.packageId) || releaseCount > REGISTRY_INDEX_MAX_RELEASES) failRegistry();
    packageIds.add(pkg.packageId);
    const versions = new Set<string>();
    for (const input of pkg.releases) {
      if (pkg.availability === 'withdrawn') {
        decodeRegistryRelease(registryIndexHistoricalReleaseSchema, input, versions);
        continue;
      }
      const release = decodeRegistryRelease(available, input, versions);
      if (release.availability === 'yanked') continue;
      const key = workshopTavernReleaseCoordinateKeyV1(pkg.packageId, release.version);
      if (!selected.has(key)) continue;
      memberships.set(key, {
        release: Object.freeze({
          packageId: pkg.packageId,
          version: release.version,
          artifact: Object.freeze({
            sha256: release.artifact.sha256,
            byteLength: release.artifact.byteLength,
            mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
          }),
          releaseDocumentSha256: release.releaseDocument.sha256,
        }),
        releaseDocumentByteLength: release.releaseDocument.byteLength,
      });
    }
  }
  return memberships;
}

export function createVerifiedRegistryAuthority(
  descriptor: RegistryDescriptor,
  evidence: WorkshopTavernApplyPlanV2['evidence'],
  memberships: ReadonlyMap<string, RegistryReleaseMembership>,
): WorkshopDymodVerifiedRegistryAuthority {
  return Object.freeze({
    identity: Object.freeze({
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    }),
    validFromEpochMilliseconds: Date.parse(descriptor.createdAt),
    expiresAtEpochMilliseconds: Date.parse(descriptor.expiresAt),
    releases: Object.freeze(evidence.map((release) => memberships.get(releaseKey(release))!.release)),
  });
}

export function createPlanSelections(
  plan: WorkshopTavernApplyPlanV2,
): ReadonlyMap<string, WorkshopTavernVerifiedPlanSelection> {
  // The plan schema already guarantees unique evidence selected by at least one side.
  const selections = new Map<string, {
    source: WorkshopTavernPlanSourcePackageV2 | null;
    target: WorkshopTavernPlanTargetPackageV2 | null;
  }>();
  for (const release of plan.evidence) selections.set(releaseKey(release), { source: null, target: null });
  for (const source of plan.source.packages) {
    const selection = selections.get(releaseKey(source.release));
    if (selection) selection.source = source;
  }
  for (const target of plan.target.packages) {
    const selection = selections.get(releaseKey(target.release));
    if (selection) selection.target = target;
  }
  return selections;
}

export function decodeArchiveContents(
  manifest: WorkshopDymodManifestWire,
  files: readonly DymodArchiveContentFile[],
): Readonly<{
  entryDocuments: ReadonlyMap<string, unknown>;
  textDocuments: ReadonlyMap<string, string>;
}> {
  const entryByPath = new Map(Object.entries(manifest.payload.entries).map(
    ([entryId, entry]) => [entry.path, { entryId, entry }] as const,
  ));
  const entryDocuments = new Map<string, unknown>();
  const textDocuments = new Map<string, string>();
  for (const { path, bytes } of files) {
    const indexed = entryByPath.get(path);
    if (indexed) {
      entryDocuments.set(indexed.entryId, decodeCanonicalJson<unknown>(
        bytes,
        workshopDymodEntrySchema(indexed.entry.type, 'contentVersion' in manifest.payload ? manifest.payload.contentVersion : 1),
      ));
    } else {
      textDocuments.set(path, decodeUtf8(bytes));
    }
  }
  return Object.freeze({ entryDocuments, textDocuments });
}

/** The signed entries the Tavern host installs, in signed inventory order. */
export function createVerifiedReleaseEntries(
  document: WorkshopReleaseDocument,
): readonly WorkshopDymodVerifiedReleaseEntry[] {
  const signed = workshopReleaseInventoryEntryIds(document.ordering);
  if (signed.length !== Object.keys(document.entries).length) fail();
  const seen = new Set<string>();
  const entries: WorkshopDymodVerifiedReleaseEntry[] = [];
  for (const entryId of signed) {
    const entry = document.entries[entryId];
    if (!entry || seen.has(entryId)) fail();
    seen.add(entryId);
    if (isWorkshopInstallableEntry(entry)) {
      entries.push(Object.freeze({
        entryId,
        kind: entry.type,
        defaultEnabled: entry.defaultEnabled,
        content: entry.content,
      }) as WorkshopDymodVerifiedReleaseEntry);
    }
  }
  return Object.freeze(entries);
}
