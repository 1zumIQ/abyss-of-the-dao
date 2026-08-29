import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  type Entry,
} from '@zip.js/zip.js';
import { z } from 'zod';

import {
  workshopTavernApplyPlanSchemaV1,
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernArtifactTransfersSchemaV1,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernPlanSourcePackageV1,
  type WorkshopTavernPlanTargetPackageV1,
  type WorkshopTavernArtifactIdentityV1,
  type WorkshopTavernRegistryIdentityV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '../workshop-tavern';
import {
  createRegistrySnapshotProtectedMessageV1,
  registrySnapshotDescriptorWireSchemaV1,
} from '../workshop-registry-authority';
import {
  WORKSHOP_DYMOD_LIMITS,
  WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
  workshopDymodEntrySchema,
  workshopDymodManifestSchemaV1,
  workshopDymodProtectedSignatureSchemaV1,
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  workshopReleaseDocumentPersistedSchema,
  type WorkshopDymodManifestV1,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from './contracts';
import {
  WorkshopDymodVerificationError,
  workshopDymodVerificationFailure,
  type WorkshopDymodVerificationStage,
} from './errors';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from './media-types';
import {
  inspectWorkshopDymodZipProfile,
  type WorkshopDymodRawZipEntry,
} from './zip-profile';
import { isSafeWorkshopMarkdownExternalLink } from './markdown-link-policy';
import { workshopDymodPackageReleaseRootAssetIds } from './release-root-policy';
import {
  inspectWorkshopCssResources,
  inspectWorkshopMarkdownResources,
} from './resource-inspector';

const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
const VERSION_NEEDED = 10;
const VERSION_MADE_BY = 0x0314;
const EXTERNAL_ATTRIBUTES = 0o100644 * 0x10000;
const REGISTRY_INDEX_MAX_PACKAGES = 10_000;
const REGISTRY_INDEX_MAX_RELEASES = 10_000;
const REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE = 256;
const REGISTRY_INDEX_MAX_CARD_MANIFESTS = 64;
const REGISTRY_RELEASE_DOCUMENT_MAX_BYTES = 12 * 1_024 * 1_024;

type WorkshopDymodReleaseEntry = WorkshopReleaseDocument['entries'][string];
type WorkshopDymodReleaseEntryKind = WorkshopDymodReleaseEntry['type'];
type WorkshopTavernVerifiedPlanSelection = Readonly<{
  source: WorkshopTavernPlanSourcePackageV1 | null;
  target: WorkshopTavernPlanTargetPackageV1 | null;
}>;

export type WorkshopDymodVerifiedReleaseEntry = {
  [Kind in WorkshopDymodReleaseEntryKind]: Readonly<{
    entryId: string;
    kind: Kind;
    defaultEnabled: boolean;
    content: Extract<
      WorkshopDymodReleaseEntry,
      { type: Kind }
    >['content'];
  }>
}[WorkshopDymodReleaseEntryKind];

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

export type WorkshopDymodTransportVerifier = Readonly<{
  verify(input: Readonly<{
    plan: WorkshopTavernApplyPlanV1;
    registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1;
    artifacts: readonly z.infer<
      typeof workshopTavernArtifactTransferSchemaV1
    >[];
  }>): Promise<WorkshopDymodVerifiedTransport>;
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
    .max(REGISTRY_RELEASE_DOCUMENT_MAX_BYTES).safe(),
  mediaType: z.literal('application/json'),
});

const registryIndexAvailableReleaseSchema = z.looseObject({
  version: z.string().min(1).max(256),
  availability: z.enum(['available', 'yanked']),
  artifact: registryIndexArtifactIdentitySchema,
  releaseDocument: registryIndexReleaseDocumentIdentitySchema,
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
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  cardManifests: z.array(z.unknown()).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryIndexPackageSchema)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
});

type RegistryReleaseMembership = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  releaseDocument: z.infer<
    typeof registryIndexReleaseDocumentIdentitySchema
  >;
}>;

type VerifiedRegistrySnapshot = Readonly<{
  authority: WorkshopDymodVerifiedRegistryAuthority;
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
}>;

export {
  WorkshopDymodVerificationError,
  type WorkshopDymodVerificationStage,
} from './errors';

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

async function sha256(bytes: Uint8Array): Promise<string> {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  )));
}

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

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

function decodeCanonicalJson<Output>(
  bytes: Uint8Array,
  schema: z.ZodType<Output>,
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
  if (!parsed.success || requireCanonicalJson(parsed.data) !== text) {
    const cause = parsed.success ? undefined : parsed.error;
    return stage === 'registry-snapshot' ? failRegistry(cause) : fail(cause);
  }
  return parsed.data;
}

function base64url(
  value: string,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Uint8Array {
  try {
    const padding = '='.repeat((4 - (value.length % 4)) % 4);
    const decoded = atob(
      value.replaceAll('-', '+').replaceAll('_', '/') + padding,
    );
    const bytes = Uint8Array.from(decoded, (character) => (
      character.charCodeAt(0)
    ));
    const canonical = btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/u, '');
    if (canonical !== value) {
      return stage === 'registry-snapshot' ? failRegistry() : fail();
    }
    return bytes;
  } catch (error) {
    return stage === 'registry-snapshot' ? failRegistry(error) : fail(error);
  }
}

async function verifyEd25519Signature(input: Readonly<{
  publicKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  protectedBytes: Uint8Array;
  stage?: WorkshopDymodVerificationStage;
}>): Promise<void> {
  const stage = input.stage ?? 'artifacts';
  if (
    input.publicKeyBytes.byteLength !== 32
    || input.signatureBytes.byteLength !== 64
  ) {
    return stage === 'registry-snapshot' ? failRegistry() : fail();
  }
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      Uint8Array.from(input.publicKeyBytes).buffer,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    if (!await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      Uint8Array.from(input.signatureBytes).buffer,
      Uint8Array.from(input.protectedBytes).buffer,
    )) {
      return stage === 'registry-snapshot' ? failRegistry() : fail();
    }
  } catch (error) {
    if (
      error instanceof WorkshopDymodVerificationError
      && error.stage === stage
    ) {
      throw error;
    }
    return stage === 'registry-snapshot' ? failRegistry(error) : fail(error);
  }
}

async function verifySignature(
  manifest: WorkshopDymodManifestV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<void> {
  const trusted = registry.data.keys[manifest.signature.keyId];
  if (!trusted) fail();
  const publicKeyBytes = base64url(trusted.value);
  const signatureBytes = base64url(manifest.signature.value);
  const protectedValue = workshopDymodProtectedSignatureSchemaV1.parse({
    context: WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
    schemaVersion: manifest.schemaVersion,
    algorithm: manifest.signature.algorithm,
    keyId: manifest.signature.keyId,
    payload: manifest.payload,
  });
  await verifyEd25519Signature({
    publicKeyBytes,
    signatureBytes,
    protectedBytes: encoder.encode(requireCanonicalJson(protectedValue)),
  });
}

async function verifyRegistrySnapshotAuthority(
  plan: WorkshopTavernApplyPlanV1,
  transfer: WorkshopTavernRegistrySnapshotTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
  observedAtEpochMilliseconds: number,
): Promise<VerifiedRegistrySnapshot> {
  const descriptor = decodeCanonicalJson(
    transfer.descriptorBytes,
    registrySnapshotDescriptorWireSchemaV1,
    'registry-snapshot',
  );
  if (registry.data.trustDomain !== descriptor.trustDomain) failRegistry();
  const trusted = registry.data.keys[descriptor.signature.keyId];
  if (!trusted) failRegistry();
  await verifyEd25519Signature({
    publicKeyBytes: base64url(trusted.value, 'registry-snapshot'),
    signatureBytes: base64url(
      descriptor.signature.value,
      'registry-snapshot',
    ),
    protectedBytes: encoder.encode(requireCanonicalJson(
      createRegistrySnapshotProtectedMessageV1(descriptor),
    )),
    stage: 'registry-snapshot',
  });
  if (
    !Number.isSafeInteger(observedAtEpochMilliseconds)
    || observedAtEpochMilliseconds < Date.parse(descriptor.createdAt)
    || observedAtEpochMilliseconds >= Date.parse(descriptor.expiresAt)
    || !sameJson(plan.registry, {
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    })
    || transfer.indexBytes.byteLength !== descriptor.indexByteLength
    || await sha256(transfer.indexBytes) !== descriptor.indexSha256
  ) {
    failRegistry();
  }

  const index = decodeCanonicalJson(
    transfer.indexBytes,
    registryIndexSelectedMembershipProjectionSchema,
    'registry-snapshot',
  );
  const memberships = new Map<string, RegistryReleaseMembership>();
  const packageIds = new Set<string>();
  let releaseCount = 0;
  for (const pkg of index.packages) {
    if (packageIds.has(pkg.packageId)) failRegistry();
    packageIds.add(pkg.packageId);
    const versions = new Set<string>();
    for (const releaseInput of pkg.releases) {
      releaseCount += 1;
      if (releaseCount > REGISTRY_INDEX_MAX_RELEASES) failRegistry();
      const historical = registryIndexHistoricalReleaseSchema.safeParse(
        releaseInput,
      );
      if (!historical.success || versions.has(historical.data.version)) {
        failRegistry();
      }
      versions.add(historical.data.version);
      if (pkg.availability !== 'available') continue;
      const release = registryIndexAvailableReleaseSchema.safeParse(
        releaseInput,
      );
      if (!release.success) failRegistry();
      if (release.data.availability !== 'available') continue;
      const key = `${pkg.packageId}\u0000${release.data.version}`;
      memberships.set(key, Object.freeze({
        release: Object.freeze({
          packageId: pkg.packageId,
          version: release.data.version,
          artifact: Object.freeze({
            sha256: release.data.artifact.sha256,
            byteLength: release.data.artifact.byteLength,
            mediaType: release.data.artifact.mediaType,
          }),
          releaseDocumentSha256: release.data.releaseDocument.sha256,
        }),
        releaseDocument: release.data.releaseDocument,
      }));
    }
  }

  const selectedMemberships = new Map<string, RegistryReleaseMembership>();
  const selectedReleases: WorkshopDymodVerifiedRegistryRelease[] = [];
  for (const release of plan.evidence) {
    const key = `${release.packageId}\u0000${release.version}`;
    const membership = memberships.get(key);
    if (
      !membership
      || !sameJson(release, membership.release)
      || selectedMemberships.has(key)
    ) {
      failRegistry();
    }
    selectedMemberships.set(key, membership);
    selectedReleases.push(membership.release);
  }
  return Object.freeze({
    authority: Object.freeze({
      identity: Object.freeze({
        trustDomain: descriptor.trustDomain,
        generation: descriptor.generation,
        indexSha256: descriptor.indexSha256,
      }),
      validFromEpochMilliseconds: Date.parse(descriptor.createdAt),
      expiresAtEpochMilliseconds: Date.parse(descriptor.expiresAt),
      releases: Object.freeze(selectedReleases),
    }),
    memberships: selectedMemberships,
  });
}

function assertZipMetadata(
  entry: Entry,
  raw: WorkshopDymodRawZipEntry,
): void {
  if (
    entry.directory
    || entry.filename !== raw.path
    || entry.rawFilename.byteLength !== raw.pathBytes.byteLength
    || !entry.rawFilename.every(
      (value, index) => value === raw.pathBytes[index],
    )
    || !entry.filenameUTF8
    || entry.encrypted
    || entry.compressionMethod !== 0
    || entry.compressedSize !== raw.byteLength
    || entry.uncompressedSize !== raw.byteLength
    || entry.signature !== raw.crc32
    || entry.version !== VERSION_NEEDED
    || entry.versionMadeBy !== VERSION_MADE_BY
    || entry.externalFileAttributes !== EXTERNAL_ATTRIBUTES
    || entry.internalFileAttributes !== 0
    || entry.diskNumberStart !== 0
    || entry.rawExtraField.byteLength !== 0
    || entry.rawComment.byteLength !== 0
    || entry.comment !== ''
    || entry.zip64 === true
  ) {
    fail();
  }
}

async function extract(
  entry: Entry,
  raw: WorkshopDymodRawZipEntry,
): Promise<Uint8Array> {
  if (entry.directory) fail();
  try {
    const bytes = await entry.getData(
      new Uint8ArrayWriter(Math.max(1, raw.byteLength)),
      {
        checkSignature: true,
        checkOverlappingEntry: true,
        strictness: 'strict',
        useWebWorkers: false,
      },
    );
    const local = entry.localDirectory;
    if (
      bytes.byteLength !== raw.byteLength
      || local === undefined
      || local.rawExtraField.byteLength !== 0
      || local.version !== VERSION_NEEDED
      || local.compressionMethod !== 0
      || local.encrypted
      || local.bitFlag.dataDescriptor
      || !local.bitFlag.languageEncodingFlag
    ) {
      fail();
    }
    return Uint8Array.from(bytes);
  } catch (error) {
    if (error instanceof WorkshopDymodVerificationError) throw error;
    return fail(error);
  }
}

async function readArchive(artifactBytes: Uint8Array): Promise<Readonly<{
  manifest: WorkshopDymodManifestV1;
  files: ReadonlyMap<string, Uint8Array>;
}>> {
  const snapshot = Uint8Array.from(artifactBytes);
  const raw = inspectWorkshopDymodZipProfile(snapshot);
  const reader = new ZipReader(new Uint8ArrayReader(snapshot), {
    checkAmbiguity: true,
    checkOverlappingEntry: true,
    checkSignature: true,
    maxAppendedDataSize: 0,
    strictness: 'strict',
    useWebWorkers: false,
  });
  try {
    const entries = await reader.getEntries({
      checkAmbiguity: true,
      maxAppendedDataSize: 0,
      strictness: 'strict',
    });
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
      await extract(entries[0]!, raw.entries[0]!),
      workshopDymodManifestSchemaV1,
    );
    const files = new Map<string, Uint8Array>();
    for (let index = 1; index < entries.length; index += 1) {
      const rawEntry = raw.entries[index]!;
      files.set(rawEntry.path, await extract(entries[index]!, rawEntry));
    }
    return Object.freeze({ manifest, files });
  } catch (error) {
    if (error instanceof WorkshopDymodVerificationError) throw error;
    return fail(error);
  } finally {
    await reader.close().catch(() => undefined);
  }
}

function assertPackageIdentity(
  document: WorkshopReleaseDocument,
  manifest: WorkshopDymodManifestV1,
): void {
  if (
    !sameJson(document.package, manifest.payload.package)
    || (
      manifest.payload.package.type === 'dlc'
        ? manifest.payload.package.id
          !== `dlc:${manifest.payload.package.name}`
        : (
          manifest.payload.package.id
            !== `mod:${manifest.payload.package.name}`
          || !manifest.payload.package.name.startsWith(
            `${manifest.payload.package.publisherId}.`,
          )
        )
    )
  ) {
    fail();
  }
}

async function assertFileClosure(
  document: WorkshopReleaseDocument,
  manifest: WorkshopDymodManifestV1,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<ReadonlyMap<string, unknown>> {
  const declaredPaths = manifest.payload.files.map(({ path }) => path);
  if (
    files.size !== manifest.payload.files.length
    || new Set(declaredPaths).size
      !== manifest.payload.files.length
    || declaredPaths.some((path, index) => (
      index > 0 && declaredPaths[index - 1]! >= path
    ))
  ) {
    fail();
  }
  const expectedPaths = new Set<string>([
    ...Object.values(manifest.payload.entries).map(({ path }) => path),
    ...document.ordering.styleOrder,
    ...(document.readme === null ? [] : ['README.md']),
  ]);
  if (
    expectedPaths.size !== files.size
    || [...files.keys()].some((path) => !expectedPaths.has(path))
  ) {
    fail();
  }
  const entryByPath = new Map(Object.entries(manifest.payload.entries).map(
    ([entryId, entry]) => [entry.path, { entryId, entry }] as const,
  ));
  if (entryByPath.size !== Object.keys(manifest.payload.entries).length) {
    fail();
  }
  const documents = new Map<string, unknown>();
  for (const declared of manifest.payload.files) {
    const bytes = files.get(declared.path);
    if (
      !bytes
      || bytes.byteLength !== declared.byteLength
      || await sha256(bytes) !== declared.sha256
    ) {
      fail();
    }
    const indexed = entryByPath.get(declared.path);
    if (indexed) {
      const entryIdFromPath = declared.path.match(/\/(entry_[^.]+)\.json$/u)?.[1];
      if (entryIdFromPath !== indexed.entryId) fail();
      const parsed = decodeCanonicalJson(
        bytes,
        workshopDymodEntrySchema(indexed.entry.type),
      );
      documents.set(indexed.entryId, parsed);
      continue;
    }
    const text = decodeUtf8(bytes);
    if (text.normalize('NFC') !== text || text.includes('\r')) fail();
    if (declared.path === 'README.md') {
      if (document.readme !== text) fail();
    } else if (document.styles[declared.path] !== text) {
      fail();
    }
  }
  if (documents.size !== Object.keys(manifest.payload.entries).length) fail();
  return documents;
}

function assertManifestReleaseClosure(
  document: WorkshopReleaseDocument,
  manifest: WorkshopDymodManifestV1,
  entryDocuments: ReadonlyMap<string, unknown>,
): void {
  assertPackageIdentity(document, manifest);
  if (
    !sameJson(document.dependencies, manifest.payload.dependencies)
    || !sameJson(document.conflicts, manifest.payload.conflicts)
    || !sameJson(document.ordering, manifest.payload.ordering)
    || Object.keys(document.entries).length
      !== Object.keys(manifest.payload.entries).length
  ) {
    fail();
  }
  const worldbookIds = new Set<number>();
  const regexIds = new Set<string>();
  for (const [entryId, releaseEntry] of Object.entries(document.entries)) {
    const manifestEntry = manifest.payload.entries[entryId];
    const content = entryDocuments.get(entryId);
    const pathEntryId = manifestEntry?.path.match(
      /\/(entry_[^.]+)\.json$/u,
    )?.[1];
    if (
      !manifestEntry
      || pathEntryId !== entryId
      || manifestEntry.type !== releaseEntry.type
      || manifestEntry.defaultEnabled !== releaseEntry.defaultEnabled
      || !sameJson(content, releaseEntry.content)
    ) {
      fail();
    }
    if (releaseEntry.type === 'regex') {
      if (regexIds.has(releaseEntry.content.id)) fail();
      regexIds.add(releaseEntry.content.id);
    } else {
      const worldbook = releaseEntry.content.worldbook;
      if (worldbookIds.has(worldbook.id)) fail();
      worldbookIds.add(worldbook.id);
    }
  }
  if (
    Object.keys(document.assets).length
      !== Object.keys(manifest.payload.assets).length
    || manifest.payload.blobs.length !== Object.keys(document.assets).length
  ) {
    fail();
  }
  const blobs = new Map(manifest.payload.blobs.map((blob) => [
    blob.blobId,
    blob,
  ]));
  if (blobs.size !== manifest.payload.blobs.length) fail();
  const manifestAssetPaths = Object.values(manifest.payload.assets)
    .map(({ path }) => path);
  const manifestAssetBlobIds = Object.values(manifest.payload.assets)
    .map(({ blobId }) => blobId);
  const blobHashes = manifest.payload.blobs.map(({ sha256 }) => sha256);
  const blobUrls = manifest.payload.blobs.map(({ url }) => url);
  if (
    new Set(manifestAssetPaths).size !== manifestAssetPaths.length
    || new Set(manifestAssetBlobIds).size !== manifestAssetBlobIds.length
    || new Set(blobHashes).size !== blobHashes.length
    || new Set(blobUrls).size !== blobUrls.length
    || manifest.payload.blobs.some((blob, index, values) => (
      blob.blobId !== `sha256:${blob.sha256}`
      || (index > 0 && values[index - 1]!.blobId >= blob.blobId)
    ))
  ) {
    fail();
  }
  for (const [assetId, releaseAsset] of Object.entries(document.assets)) {
    const asset = manifest.payload.assets[assetId];
    const blob = asset ? blobs.get(asset.blobId) : undefined;
    if (
      !asset
      || !blob
      || asset.label !== releaseAsset.label
      || asset.path !== releaseAsset.path
      || asset.blobId !== releaseAsset.blobId
      || blob.sha256 !== releaseAsset.sha256
      || blob.byteLength !== releaseAsset.byteLength
      || blob.mimeType !== releaseAsset.mediaType
      || blob.width !== releaseAsset.width
      || blob.height !== releaseAsset.height
      || releaseAsset.blobId !== `sha256:${releaseAsset.sha256}`
    ) {
      fail();
    }
  }
}

function assertResourceClosure(
  document: WorkshopReleaseDocument,
  manifest: WorkshopDymodManifestV1,
): void {
  const assets = Object.entries(document.assets);
  const totalImageBytes = assets.reduce(
    (total, [, asset]) => total + asset.byteLength,
    0,
  );
  if (
    assets.length > WORKSHOP_DYMOD_LIMITS.imageCount
    || totalImageBytes > WORKSHOP_DYMOD_LIMITS.releaseImageBytes
    || assets.some(([, asset]) => (
      asset.byteLength > WORKSHOP_DYMOD_LIMITS.imageBytes
      || asset.width > WORKSHOP_DYMOD_LIMITS.imageMaxEdge
      || asset.height > WORKSHOP_DYMOD_LIMITS.imageMaxEdge
    ))
  ) {
    fail();
  }
  const blobs = new Map(manifest.payload.blobs.map((blob) => [
    blob.blobId,
    blob,
  ]));
  const assetIdByUrl = new Map<string, string>();
  for (const [assetId, asset] of assets) {
    const blob = blobs.get(asset.blobId);
    if (!blob) fail();
    let url: URL;
    try {
      url = new URL(blob.url);
    } catch (error) {
      return fail(error);
    }
    if (
      url.protocol !== 'https:'
      || url.username !== ''
      || url.password !== ''
      || url.pathname !== `/${asset.pathname}`
      || url.search !== ''
      || url.hash !== ''
      || url.toString() !== blob.url
      || assetIdByUrl.has(blob.url)
    ) {
      fail();
    }
    assetIdByUrl.set(blob.url, assetId);
  }

  const referenced = new Set(
    workshopDymodPackageReleaseRootAssetIds(document.assets),
  );
  try {
    const addMarkdownReferences = (
      source: string,
      { allowRawHtml }: Readonly<{ allowRawHtml: boolean }>,
    ) => {
      const inspection = inspectWorkshopMarkdownResources(source);
      if (!allowRawHtml && inspection.rawHtmlRanges.length > 0) fail();
      for (const reference of inspection.references) {
        const assetId = assetIdByUrl.get(reference.destination);
        if (assetId) {
          referenced.add(assetId);
        } else if (
          reference.kind === 'image'
          || !isSafeWorkshopMarkdownExternalLink(reference.destination)
        ) {
          fail();
        }
      }
    };
    for (const entry of Object.values(document.entries)) {
      if (entry.type === 'regex') continue;
      for (const image of entry.content.images) {
        const assetId = assetIdByUrl.get(image.url);
        if (!assetId) fail();
        referenced.add(assetId);
      }
      addMarkdownReferences(entry.content.worldbook.content, { allowRawHtml: true });
    }
    if (document.readme !== null) {
      addMarkdownReferences(document.readme, { allowRawHtml: false });
    }
    for (const css of Object.values(document.styles)) {
      const inspection = inspectWorkshopCssResources(css);
      if (inspection.importRanges.length > 0) fail();
      for (const reference of inspection.references) {
        const assetId = reference.destination === null
          ? undefined
          : assetIdByUrl.get(reference.destination);
        if (!assetId) fail();
        referenced.add(assetId);
      }
    }
  } catch (error) {
    if (error instanceof WorkshopDymodVerificationError) throw error;
    fail(error);
  }
  if (
    referenced.size !== assets.length
    || assets.some(([assetId]) => !referenced.has(assetId))
  ) {
    fail();
  }
}

function createVerifiedReleaseEntries(
  selection: WorkshopTavernVerifiedPlanSelection,
  document: WorkshopReleaseDocument,
): readonly WorkshopDymodVerifiedReleaseEntry[] {
  const orderedEntryIds = [
    ...document.ordering.worldbookOrder,
    ...document.ordering.regexOrder,
  ];
  if (
    new Set(orderedEntryIds).size !== orderedEntryIds.length
    || orderedEntryIds.length !== Object.keys(document.entries).length
  ) {
    fail();
  }
  const entries = Object.freeze(orderedEntryIds.map((entryId) => {
    const entry = document.entries[entryId];
    if (!entry) return fail();
    return Object.freeze({
      entryId,
      kind: entry.type,
      defaultEnabled: entry.defaultEnabled,
      content: entry.content,
    }) as WorkshopDymodVerifiedReleaseEntry;
  }));

  const assertPlanInventory = (
    planned: WorkshopTavernPlanSourcePackageV1
      | WorkshopTavernPlanTargetPackageV1,
    exact: boolean,
  ) => {
    const selectedEntryIds = new Set(planned.entries.map(({ entryId }) => entryId));
    if (
      selectedEntryIds.size !== planned.entries.length
      || (exact && planned.entries.length !== orderedEntryIds.length)
    ) {
      fail();
    }
    const expectedEntryIds = orderedEntryIds.filter((entryId) => (
      selectedEntryIds.has(entryId)
    ));
    if (expectedEntryIds.length !== planned.entries.length) fail();
    for (const [index, intent] of planned.entries.entries()) {
      const entryId = expectedEntryIds[index];
      const entry = entryId === undefined ? undefined : document.entries[entryId];
      if (
        entry === undefined
        || intent.entryId !== entryId
        || intent.kind !== entry.type
      ) {
        fail();
      }
    }
  };
  if (selection.source !== null) assertPlanInventory(selection.source, false);
  if (selection.target !== null) assertPlanInventory(selection.target, true);
  return entries;
}

async function verifyArtifact(
  selection: WorkshopTavernVerifiedPlanSelection,
  membership: RegistryReleaseMembership,
  transfer: z.infer<typeof workshopTavernArtifactTransferSchemaV1>,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<WorkshopDymodVerifiedReleaseMaterial> {
  if (
    !sameJson(transfer.release, membership.release)
    || transfer.artifactBytes.byteLength
      !== membership.release.artifact.byteLength
    || transfer.artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes
    || await sha256(transfer.artifactBytes)
      !== membership.release.artifact.sha256
    || await sha256(transfer.releaseDocumentBytes)
      !== membership.release.releaseDocumentSha256
    || transfer.releaseDocumentBytes.byteLength
      > WORKSHOP_DYMOD_LIMITS.releaseDocumentBytes
  ) {
    fail();
  }
  const document = decodeCanonicalJson(
    transfer.releaseDocumentBytes,
    workshopReleaseDocumentPersistedSchema,
  );
  if (
    document.package.id !== membership.release.packageId
    || document.package.version !== membership.release.version
    || !sameJson(document.artifact, membership.release.artifact)
  ) {
    fail();
  }
  const archive = await readArchive(transfer.artifactBytes);
  await verifySignature(archive.manifest, registry);
  const entryDocuments = await assertFileClosure(
    document,
    archive.manifest,
    archive.files,
  );
  assertManifestReleaseClosure(document, archive.manifest, entryDocuments);
  assertResourceClosure(document, archive.manifest);
  const entries = createVerifiedReleaseEntries(selection, document);
  return Object.freeze({
    release: membership.release,
    package: document.package,
    entries,
  });
}

/**
 * Verifies transport bytes without any Workshop session, Blob, or Tavern API
 * capability. Every apply independently proves its signed RegistrySnapshot;
 * the iframe's generation and Index hash declarations are never accepted as
 * ledger provenance on their own.
 */
export function createWorkshopDymodTransportVerifier(
  publicKeyRegistryInput: unknown,
  options: WorkshopDymodTransportVerifierOptions = {},
): WorkshopDymodTransportVerifier {
  const now = options.now ?? Date.now;
  return Object.freeze({
    async verify(rawInput) {
      let stage: WorkshopDymodVerificationStage = 'registry-snapshot';
      try {
        const plan = workshopTavernApplyPlanSchemaV1.parse(rawInput.plan);
        const registrySnapshot =
          workshopTavernRegistrySnapshotTransferSchemaV1.parse(
            rawInput.registrySnapshot,
          );
        requireCanonicalJson(publicKeyRegistryInput);
        const registry = workshopDymodPublicKeyRegistryEnvelopeSchemaV1.parse(
          publicKeyRegistryInput,
        );
        const verifiedRegistry = await verifyRegistrySnapshotAuthority(
          plan,
          registrySnapshot,
          registry,
          now(),
        );
        stage = 'artifacts';
        const artifacts = workshopTavernArtifactTransfersSchemaV1.parse(
          rawInput.artifacts,
        );
        const sourcePackages = new Map(plan.source.packages.map((pkg) => [
          `${pkg.release.packageId}\u0000${pkg.release.version}`,
          pkg,
        ]));
        const targetPackages = new Map(plan.target.packages.map((pkg) => [
          `${pkg.release.packageId}\u0000${pkg.release.version}`,
          pkg,
        ]));
        const planPackages = new Map<
          string,
          WorkshopTavernVerifiedPlanSelection
        >();
        for (const release of plan.evidence) {
          const key = `${release.packageId}\u0000${release.version}`;
          const source = sourcePackages.get(key) ?? null;
          const target = targetPackages.get(key) ?? null;
          if ((source === null && target === null) || planPackages.has(key)) fail();
          planPackages.set(key, Object.freeze({ source, target }));
        }

        const transferKeys = new Set<string>();
        const artifactHashes = new Set<string>();
        for (const transfer of artifacts) {
          const key = `${transfer.release.packageId}\u0000`
            + transfer.release.version;
          const selection = planPackages.get(key);
          const membership = verifiedRegistry.memberships.get(key);
          if (
            transferKeys.has(key)
            || artifactHashes.has(transfer.release.artifact.sha256)
            || !selection
            || !membership
            || transfer.releaseDocumentBytes.byteLength
              !== membership.releaseDocument.byteLength
            || !sameJson(transfer.release, membership.release)
          ) {
            fail();
          }
          transferKeys.add(key);
          artifactHashes.add(transfer.release.artifact.sha256);
        }
        if (transferKeys.size !== plan.evidence.length) fail();
        const materials: WorkshopDymodVerifiedReleaseMaterial[] = [];
        for (const artifact of artifacts) {
          const key = `${artifact.release.packageId}\u0000`
            + artifact.release.version;
          const selection = planPackages.get(key);
          const membership = verifiedRegistry.memberships.get(key);
          if (!selection || !membership) fail();
          materials.push(await verifyArtifact(
            selection,
            membership,
            artifact,
            registry,
          ));
        }
        return Object.freeze({
          registry: verifiedRegistry.authority,
          materials: Object.freeze(materials),
        });
      } catch (error) {
        if (error instanceof WorkshopDymodVerificationError) throw error;
        throw workshopDymodVerificationFailure(error, stage);
      }
    },
  });
}
