import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  type Entry,
} from '@zip.js/zip.js';
import { z } from 'zod';

import {
  parseWorkshopManagedEntryMarkerV1,
  workshopTavernApplyPlanSchemaV1,
  workshopTavernArtifactTransferSchemaV1,
  type WorkshopTavernApplyPlanV1,
} from '../workshop-tavern';
import {
  WORKSHOP_DYMOD_LIMITS,
  WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
  projectWorkshopReleaseDocumentToV1,
  workshopDymodEntrySchema,
  workshopDymodManifestSchemaV1,
  workshopDymodProtectedSignatureSchemaV1,
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  workshopReleaseDocumentPersistedSchema,
  type WorkshopDymodManifestV1,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocumentV1,
} from './contracts';
import {
  WorkshopDymodVerificationError,
  workshopDymodVerificationFailure,
} from './errors';
import {
  inspectWorkshopDymodZipProfile,
  type WorkshopDymodRawZipEntry,
} from './zip-profile';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from './tavern-projector';
import { projectWorkshopCharacterImagesV1 } from './character-image-projector';
import { isSafeWorkshopMarkdownExternalLink } from './markdown-link-policy';
import {
  inspectWorkshopCssResources,
  inspectWorkshopMarkdownResources,
} from './resource-inspector';

const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
const VERSION_NEEDED = 10;
const VERSION_MADE_BY = 0x0314;
const EXTERNAL_ATTRIBUTES = 0o100644 * 0x10000;

export type WorkshopDymodTransportVerifier = Readonly<{
  verify(input: Readonly<{
    plan: WorkshopTavernApplyPlanV1;
    artifacts: readonly z.infer<
      typeof workshopTavernArtifactTransferSchemaV1
    >[];
  }>): Promise<void>;
}>;

function fail(cause?: unknown): never {
  throw workshopDymodVerificationFailure(cause);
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
): Output {
  const text = decodeUtf8(bytes);
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    return fail(error);
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success || requireCanonicalJson(parsed.data) !== text) {
    return fail(parsed.success ? undefined : parsed.error);
  }
  return parsed.data;
}

function base64url(value: string): Uint8Array {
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
    if (canonical !== value) return fail();
    return bytes;
  } catch (error) {
    return fail(error);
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
  if (publicKeyBytes.byteLength !== 32 || signatureBytes.byteLength !== 64) {
    fail();
  }
  const protectedValue = workshopDymodProtectedSignatureSchemaV1.parse({
    context: WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
    schemaVersion: manifest.schemaVersion,
    algorithm: manifest.signature.algorithm,
    keyId: manifest.signature.keyId,
    payload: manifest.payload,
  });
  try {
    const publicKeyBuffer = Uint8Array.from(publicKeyBytes).buffer;
    const signatureBuffer = Uint8Array.from(signatureBytes).buffer;
    const protectedBytes = encoder.encode(
      requireCanonicalJson(protectedValue),
    ).buffer;
    const key = await crypto.subtle.importKey(
      'raw',
      publicKeyBuffer,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    if (!await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      signatureBuffer,
      protectedBytes,
    )) {
      fail();
    }
  } catch (error) {
    if (error instanceof WorkshopDymodVerificationError) throw error;
    fail(error);
  }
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
  document: WorkshopReleaseDocumentV1,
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
  document: WorkshopReleaseDocumentV1,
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
  document: WorkshopReleaseDocumentV1,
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
      const worldbook = releaseEntry.type === 'character'
        ? releaseEntry.content.worldbook
        : releaseEntry.content;
      if (worldbookIds.has(worldbook.id)) fail();
      worldbookIds.add(worldbook.id);
      if (releaseEntry.type === 'character') {
        const referenced = [
          ...(releaseEntry.content.portrait
            ? [releaseEntry.content.portrait]
            : []),
          ...releaseEntry.content.portraitVariants.map(({ image }) => image),
        ];
        if (referenced.some((assetId) => !(assetId in document.assets))) {
          fail();
        }
      }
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
  document: WorkshopReleaseDocumentV1,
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
      || asset.width > 4_096
      || asset.height > 4_096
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

  const referenced = new Set<string>();
  for (const entry of Object.values(document.entries)) {
    if (entry.type !== 'character') continue;
    if (entry.content.portrait) referenced.add(entry.content.portrait);
    for (const variant of entry.content.portraitVariants) {
      referenced.add(variant.image);
    }
  }
  try {
    if (document.readme !== null) {
      const inspection = inspectWorkshopMarkdownResources(document.readme);
      if (inspection.rawHtmlRanges.length > 0) fail();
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

function markerFor(
  markerText: string,
  document: WorkshopReleaseDocumentV1,
  artifactSha256: string,
  entryId: string,
): void {
  const marker = parseWorkshopManagedEntryMarkerV1(markerText);
  if (
    !marker
    || marker.title !== document.package.displayName
    || marker.packageType !== document.package.type
    || marker.packageId !== document.package.id
    || marker.version !== document.package.version
    || marker.artifactSha256Prefix !== artifactSha256.slice(0, 16)
    || marker.entryId !== entryId
  ) {
    fail();
  }
}

function assertPlanContent(
  plan: WorkshopTavernApplyPlanV1,
  release: WorkshopTavernApplyPlanV1['packages'][number],
  document: WorkshopReleaseDocumentV1,
  manifest: WorkshopDymodManifestV1,
): void {
  const blobs = new Map(manifest.payload.blobs.map((blob) => [
    blob.blobId,
    blob,
  ] as const));
  const characterImages = projectWorkshopCharacterImagesV1(
    document,
    (assetId) => {
      const manifestAsset = manifest.payload.assets[assetId];
      const blob = manifestAsset ? blobs.get(manifestAsset.blobId) : undefined;
      if (!blob) return fail();
      return blob.url;
    },
  );
  if (
    release.entries.length !== Object.keys(document.entries).length
    || new Set(release.entries.map(({ entryId }) => entryId)).size
      !== release.entries.length
    || !sameJson(release.imageAssets, characterImages.imageAssets)
  ) {
    fail();
  }
  const worldbookTargets = new Map(plan.worldbookEntries
    .filter(({ identity }) => identity.packageId === release.release.packageId)
    .map((target) => [target.identity.entryId, target] as const));
  const regexTargets = new Map(plan.regexes
    .filter(({ identity }) => identity.packageId === release.release.packageId)
    .map((target) => [target.identity.entryId, target] as const));
  for (const inventory of release.entries) {
    const entry = document.entries[inventory.entryId];
    if (!entry || entry.type !== inventory.kind) fail();
    if (
      entry.type === 'character'
      && (
        inventory.displayName !== entry.content.displayName
        || !sameJson(
          inventory.images,
          characterImages.imagesByEntryId.get(inventory.entryId) ?? [],
        )
      )
    ) {
      fail();
    }
    if (entry.type === 'regex') {
      const target = regexTargets.get(inventory.entryId);
      if (
        !target
        || inventory.regexId === undefined
        || !sameJson(target.identity, {
          packageId: release.release.packageId,
          version: release.release.version,
          artifactSha256: release.release.artifact.sha256,
          entryId: inventory.entryId,
          kind: 'regex',
        })
      ) {
        fail();
      }
      markerFor(
        target.regex.scriptName,
        document,
        release.release.artifact.sha256,
        inventory.entryId,
      );
      if (!sameJson(
        target.regex,
        projectWorkshopDymodRegexToTavernV1(
          entry.content,
          target.regex.scriptName,
          inventory.regexId,
          inventory.enabled,
        ),
      )) {
        fail();
      }
      regexTargets.delete(inventory.entryId);
    } else {
      const target = worldbookTargets.get(inventory.entryId);
      if (
        !target
        || inventory.regexId !== undefined
        || !sameJson(target.identity, {
          packageId: release.release.packageId,
          version: release.release.version,
          artifactSha256: release.release.artifact.sha256,
          entryId: inventory.entryId,
          kind: entry.type,
        })
      ) {
        fail();
      }
      markerFor(
        target.entry.name,
        document,
        release.release.artifact.sha256,
        inventory.entryId,
      );
      const source = entry.type === 'character'
        ? entry.content.worldbook
        : entry.content;
      if (!sameJson(
        target.entry,
        projectWorkshopDymodWorldbookToTavernV1(
          source,
          target.entry.name,
          inventory.enabled,
        ),
      )) {
        fail();
      }
      worldbookTargets.delete(inventory.entryId);
    }
  }
  if (worldbookTargets.size !== 0 || regexTargets.size !== 0) fail();
}

async function verifyArtifact(
  plan: WorkshopTavernApplyPlanV1,
  transfer: z.infer<typeof workshopTavernArtifactTransferSchemaV1>,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<void> {
  const selected = plan.packages.find(({ release }) => (
    release.packageId === transfer.release.packageId
    && release.version === transfer.release.version
  ));
  if (
    !selected
    || !sameJson(selected.release, {
      packageId: transfer.release.packageId,
      version: transfer.release.version,
      artifact: transfer.release.artifact,
      releaseDocumentSha256: transfer.release.releaseDocumentSha256,
    })
    || transfer.artifactBytes.byteLength
      !== transfer.release.artifact.byteLength
    || transfer.artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes
    || await sha256(transfer.artifactBytes)
      !== transfer.release.artifact.sha256
    || await sha256(transfer.releaseDocumentBytes)
      !== transfer.release.releaseDocumentSha256
    || transfer.releaseDocumentBytes.byteLength
      > WORKSHOP_DYMOD_LIMITS.releaseDocumentBytes
  ) {
    fail();
  }
  const persistedDocument = decodeCanonicalJson(
    transfer.releaseDocumentBytes,
    workshopReleaseDocumentPersistedSchema,
  );
  const document = projectWorkshopReleaseDocumentToV1(persistedDocument);
  if (
    document.package.id !== transfer.release.packageId
    || document.package.version !== transfer.release.version
    || !sameJson(document.artifact, transfer.release.artifact)
  ) {
    fail();
  }
  const archive = await readArchive(transfer.artifactBytes);
  if (
    archive.manifest.signature.keyId !== transfer.release.signingKeyId
    || registry.data.trustDomain !== plan.registry.trustDomain
  ) {
    fail();
  }
  await verifySignature(archive.manifest, registry);
  const entryDocuments = await assertFileClosure(
    document,
    archive.manifest,
    archive.files,
  );
  assertManifestReleaseClosure(document, archive.manifest, entryDocuments);
  assertResourceClosure(document, archive.manifest);
  assertPlanContent(plan, selected, document, archive.manifest);
}

/**
 * Verifies transport bytes without any Workshop session, Blob, or Tavern API
 * capability. An absent key registry only blocks operations that actually
 * transfer a changed release; pure uninstall and unchanged-release plans do
 * not gain a synthetic online dependency.
 */
export function createWorkshopDymodTransportVerifier(
  publicKeyRegistryInput: unknown,
): WorkshopDymodTransportVerifier {
  return Object.freeze({
    async verify(rawInput) {
      try {
        const plan = workshopTavernApplyPlanSchemaV1.parse(rawInput.plan);
        const artifacts = z.array(workshopTavernArtifactTransferSchemaV1)
          .max(256)
          .parse(rawInput.artifacts);
        if (artifacts.length === 0) return;
        requireCanonicalJson(publicKeyRegistryInput);
        const registry = workshopDymodPublicKeyRegistryEnvelopeSchemaV1.parse(
          publicKeyRegistryInput,
        );
        const keys = new Set<string>();
        for (const artifact of artifacts) {
          const key = `${artifact.release.packageId}\u0000`
            + artifact.release.version;
          if (keys.has(key)) fail();
          keys.add(key);
          await verifyArtifact(plan, artifact, registry);
        }
      } catch (error) {
        if (error instanceof WorkshopDymodVerificationError) throw error;
        fail(error);
      }
    },
  });
}
