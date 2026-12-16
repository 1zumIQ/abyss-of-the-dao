import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { matchesCanonicalJsonText, safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  type Entry,
} from '@zip.js/zip.js';
import { z } from 'zod';

import { digestSha256 } from '@daoyuan/crypto/sha256';
export { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';


import {
  workshopTavernArtifactTransferSchemaV1,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernPlanSourcePackageV2,
  type WorkshopTavernPlanTargetPackageV2,
  type WorkshopTavernArtifactIdentityV1,
  type WorkshopTavernRegistryIdentityV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';
import {
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import {
  workshopDymodEntrySchema,
  workshopDymodManifestWireSchema,
  type WorkshopDymodManifestWire,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import {
  WorkshopDymodVerificationError,
  workshopDymodVerificationFailure,
  type WorkshopDymodVerificationStage,
} from './errors';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  isWorkshopInstallableEntry,
  workshopReleaseInventoryEntryIds,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import {
  inspectDymodRawZipProfile,
  type DymodRawZipEntry,
} from '@daoyuan/domain/dymod/archive-profile';
import { DYMOD_ARCHIVE_BUILD_PROFILE_V2 } from '@daoyuan/domain/dymod/build-profile';
import {
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/snapshot-limits';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
const decoder = new TextDecoder('utf-8', { fatal: true });
export { REGISTRY_INDEX_MAX_RELEASES };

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

export type WorkshopDymodVerifiedRegistryRelease = Readonly<{
  packageId: string;
  version: string;
  artifact: WorkshopTavernArtifactIdentityV1;
  releaseDocumentSha256: string;
}>;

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
  artifacts: readonly z.infer<typeof workshopTavernArtifactTransferSchemaV1>[];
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

const registryIndexHistoricalReleaseSchema = z.looseObject({
  version: z.string().min(1).max(256),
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
  releaseDocument: z.infer<
    typeof registryIndexReleaseDocumentIdentitySchema
  >;
}>;

export type VerifiedRegistrySnapshot = Readonly<{
  authority: WorkshopDymodVerifiedRegistryAuthority;
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
}>;

function fail(cause?: unknown): never {
  throw workshopDymodVerificationFailure(cause);
}

function failRegistry(cause?: unknown): never {
  throw workshopDymodVerificationFailure(cause, 'registry-snapshot');
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

export function sha256(bytes: Uint8Array): Promise<string> {
  return runPromise(Effect.map(portStep(() => digestSha256(bytes)), (digest) => bytesToHex(new Uint8Array(digest))));
}

export const sameJson = safeCanonicalJsonEquals;

function decodeUtf8(bytes: Uint8Array): string {
  if (
    bytes.byteLength >= 3
    && bytes[0] === 0xef
    && bytes[1] === 0xbb
    && bytes[2] === 0xbf
  ) {
    return fail();
  }
  try {
    return decoder.decode(bytes);
  } catch (error) {
    return fail(error);
  }
}

export function decodeCanonicalJson<Output>(
  bytes: Uint8Array,
  schema: Pick<z.ZodType<Output>, 'safeParse'>,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Output {
  let text: string;
  try {
    text = decodeUtf8(bytes);
  } catch (error) {
    if (error instanceof WorkshopDymodVerificationError) {
      if (error.stage === stage) throw error;
      return stage === 'registry-snapshot' ? failRegistry(error) : fail(error);
    }
    return stage === 'registry-snapshot' ? failRegistry(error) : fail(error);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    return stage === 'registry-snapshot' ? failRegistry(error) : fail(error);
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success || !matchesCanonicalJsonText(parsed.data, text)) {
    const cause = parsed.success ? undefined : parsed.error;
    return stage === 'registry-snapshot' ? failRegistry(cause) : fail(cause);
  }
  return parsed.data;
}

export function base64url(
  value: string,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Uint8Array {
  const bytes = decodeCanonicalBase64Url(value);
  if (bytes === null) {
    return stage === 'registry-snapshot' ? failRegistry() : fail();
  }
  return bytes;
}


export type RegistryDescriptor = z.infer<
  typeof registrySnapshotDescriptorWireSchemaV1
>;

export type RegistryIndexPackage = Readonly<{
  packageId: string;
  releases: readonly Readonly<{
    version: string;
    membership: RegistryReleaseMembership | null;
  }>[];
}>;

export function decodeRegistryIndex(bytes: Uint8Array) {
  return decodeCanonicalJson(
    bytes,
    registryMembershipReader,
    'registry-snapshot',
  );
}

export function decodeRegistryPackages(
  index: ReturnType<typeof decodeRegistryIndex>,
): readonly RegistryIndexPackage[] {
  return Object.freeze(index.packages.map((pkg) => Object.freeze({
    packageId: pkg.packageId,
    releases: Object.freeze(pkg.releases.map((input) => {
      if (pkg.availability === 'withdrawn') {
        const historical = registryIndexHistoricalReleaseSchema.safeParse(input);
        if (!historical.success) return failRegistry(historical.error);
        return Object.freeze({ version: historical.data.version, membership: null });
      }
      const parsed = (index.schemaVersion >= 4
        ? registryIndexCompactReleaseSchema
        : registryIndexAvailableReleaseSchema).safeParse(input);
      if (!parsed.success) {
        const historical = registryIndexHistoricalReleaseSchema.safeParse(input);
        return failRegistry(historical.success ? parsed.error : historical.error);
      }
      const release = parsed.data;
      return Object.freeze({
        version: release.version,
        membership: release.availability === 'yanked' ? null : Object.freeze({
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
          releaseDocument: Object.freeze({ ...release.releaseDocument, mediaType: 'application/json' as const }),
        }),
      });
    })),
  })));
}

export function releaseKey(release: Readonly<{
  packageId: string;
  version: string;
}>): string {
  return `${release.packageId}\u0000${release.version}`;
}

export function indexMemberships(
  packages: readonly RegistryIndexPackage[],
): ReadonlyMap<string, RegistryReleaseMembership> {
  return new Map(packages.flatMap((pkg) => pkg.releases.flatMap(
    ({ membership }) => membership === null
      ? []
      : [[releaseKey(membership.release), membership] as const],
  )));
}

export function createVerifiedRegistrySnapshot(
  descriptor: RegistryDescriptor,
  evidence: WorkshopTavernApplyPlanV2['evidence'],
  memberships: ReadonlyMap<string, RegistryReleaseMembership>,
): VerifiedRegistrySnapshot {
  const selected = evidence.map((release) => (
    [releaseKey(release), memberships.get(releaseKey(release))!] as const
  ));
  return Object.freeze({
    authority: Object.freeze({
      identity: Object.freeze({
        trustDomain: descriptor.trustDomain,
        generation: descriptor.generation,
        indexSha256: descriptor.indexSha256,
      }),
      validFromEpochMilliseconds: Date.parse(descriptor.createdAt),
      expiresAtEpochMilliseconds: Date.parse(descriptor.expiresAt),
      releases: Object.freeze(selected.map(([, value]) => value.release)),
    }),
    memberships: new Map(selected),
  });
}

export function createPlanSelections(
  plan: WorkshopTavernApplyPlanV2,
): ReadonlyMap<string, WorkshopTavernVerifiedPlanSelection> {
  const source = new Map(plan.source.packages.map((pkg) => [
    releaseKey(pkg.release), pkg,
  ]));
  const target = new Map(plan.target.packages.map((pkg) => [
    releaseKey(pkg.release), pkg,
  ]));
  return new Map(plan.evidence.map((release) => {
    const key = releaseKey(release);
    return [key, Object.freeze({
      source: source.get(key) ?? null,
      target: target.get(key) ?? null,
    })];
  }));
}

function assertZipMetadata(
  entry: Entry,
  raw: DymodRawZipEntry,
): void {
  const profile = DYMOD_ARCHIVE_BUILD_PROFILE_V2;
  if (
    entry.directory
    || entry.filename !== raw.path
    || entry.rawFilename.byteLength !== raw.pathBytes.byteLength
    || !entry.rawFilename.every(
      (value, index) => value === raw.pathBytes[index],
    )
    || !entry.filenameUTF8
    || entry.encrypted
    || entry.compressionMethod !== profile.compressionMethod
    || entry.compressedSize !== raw.byteLength
    || entry.uncompressedSize !== raw.byteLength
    || entry.signature !== raw.crc32
    || entry.version !== profile.versionNeededToExtract
    || entry.versionMadeBy !== profile.versionMadeBy
    || entry.externalFileAttributes !== profile.externalFileAttributes
    || entry.internalFileAttributes !== profile.internalFileAttributes
    || entry.diskNumberStart !== 0
    || entry.rawExtraField.byteLength !== 0
    || entry.rawComment.byteLength !== 0
    || entry.comment !== ''
    || entry.zip64 === true
  ) {
    fail();
  }
}

/** Keeps a verification failure as raised and turns any other into one. */
function asVerificationFailure(error: unknown): unknown {
  return error instanceof WorkshopDymodVerificationError ? error : workshopDymodVerificationFailure(error);
}

function extract(
  entry: Entry,
  raw: DymodRawZipEntry,
): Effect.Effect<Uint8Array, unknown> {
  if (entry.directory) return Effect.fail(workshopDymodVerificationFailure());
  return Effect.gen(function* () {
    const bytes = yield* portStep(() => entry.getData(
      new Uint8ArrayWriter(Math.max(1, raw.byteLength)),
      {
        checkSignature: true,
        checkOverlappingEntry: true,
        strictness: 'strict',
        useWebWorkers: false,
      },
    ));
    const local = entry.localDirectory;
    if (
      bytes.byteLength !== raw.byteLength
      || local === undefined
      || local.rawExtraField.byteLength !== 0
      || local.version !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.versionNeededToExtract
      || local.compressionMethod !== DYMOD_ARCHIVE_BUILD_PROFILE_V2.compressionMethod
      || local.encrypted
      || local.bitFlag.dataDescriptor
      || !local.bitFlag.languageEncodingFlag
    ) {
      return yield* Effect.fail(workshopDymodVerificationFailure());
    }
    return Uint8Array.from(bytes);
  }).pipe(Effect.catchDefect(Effect.fail), Effect.mapError(asVerificationFailure));
}

export function readArchive(artifactBytes: Uint8Array): Promise<Readonly<{
  manifest: WorkshopDymodManifestWire;
  files: ReadonlyMap<string, Uint8Array>;
}>> {
  return runPromise(Effect.suspend(() => {
    const snapshot = Uint8Array.from(artifactBytes);
    let raw: ReturnType<typeof inspectDymodRawZipProfile>;
    try {
      raw = inspectDymodRawZipProfile(snapshot);
    } catch {
      return Effect.fail(workshopDymodVerificationFailure());
    }
    const reader = new ZipReader(new Uint8ArrayReader(snapshot), {
      checkAmbiguity: true,
      checkOverlappingEntry: true,
      checkSignature: true,
      maxAppendedDataSize: 0,
      strictness: 'strict',
      useWebWorkers: false,
    });
    return Effect.gen(function* () {
      const entries = yield* portStep(() => reader.getEntries({
        checkAmbiguity: true,
        maxAppendedDataSize: 0,
        strictness: 'strict',
      }));
      if (
        reader.comment.byteLength !== 0
        || entries.length !== raw.entries.length
      ) {
        fail();
      }
      entries.forEach((entry, index) => {
        assertZipMetadata(entry, raw.entries[index]!);
      });
      const manifest = decodeCanonicalJson(
        yield* extract(entries[0]!, raw.entries[0]!),
        workshopDymodManifestWireSchema,
      );
      const files = new Map<string, Uint8Array>();
      for (let index = 1; index < entries.length; index += 1) {
        const rawEntry = raw.entries[index]!;
        files.set(rawEntry.path, yield* extract(entries[index]!, rawEntry));
      }
      return Object.freeze({ manifest, files });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError(asVerificationFailure),
      // Releasing a reader whose result or verification failure is already decided.
      Effect.ensuring(portStep(() => reader.close()).pipe(Effect.ignore)),
    );
  }));
}

export function decodeArchiveContents(
  manifest: WorkshopDymodManifestWire,
  files: ReadonlyMap<string, Uint8Array>,
): Readonly<{
  entryDocuments: ReadonlyMap<string, unknown>;
  textDocuments: ReadonlyMap<string, string>;
}> {
  const entryByPath = new Map(Object.entries(manifest.payload.entries).map(
    ([entryId, entry]) => [entry.path, { entryId, entry }] as const,
  ));
  const entryDocuments = new Map<string, unknown>();
  const textDocuments = new Map<string, string>();
  for (const declared of manifest.payload.files) {
    const bytes = files.get(declared.path)!;
    const indexed = entryByPath.get(declared.path);
    if (indexed) {
      entryDocuments.set(indexed.entryId, decodeCanonicalJson<unknown>(
        bytes,
        workshopDymodEntrySchema(indexed.entry.type, 'contentVersion' in manifest.payload ? manifest.payload.contentVersion : 1),
      ));
    } else {
      textDocuments.set(declared.path, decodeUtf8(bytes));
    }
  }
  return Object.freeze({ entryDocuments, textDocuments });
}

/** The signed entries the Tavern host installs, in signed inventory order. */
export function createVerifiedReleaseEntries(
  document: WorkshopReleaseDocument,
): readonly WorkshopDymodVerifiedReleaseEntry[] {
  return Object.freeze(workshopReleaseInventoryEntryIds(document.ordering).flatMap((entryId) => {
    const entry = document.entries[entryId]!;
    return isWorkshopInstallableEntry(entry)
      ? [Object.freeze({
          entryId,
          kind: entry.type,
          defaultEnabled: entry.defaultEnabled,
          content: entry.content,
        }) as WorkshopDymodVerifiedReleaseEntry]
      : [];
  }));
}
