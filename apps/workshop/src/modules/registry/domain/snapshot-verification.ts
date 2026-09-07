import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  RegistrySnapshotDescriptorSchemaVersion,
  parseRegistryReleaseLocatorPathnameV1,
} from './snapshot-common';
import {
  verifyRegistryCanonicalWireBytes,
  verifyRegistryVersionedCanonicalWireBytes,
  type VerifiedRegistryCanonicalWireBytes,
  type VerifiedRegistryVersionedCanonicalWireBytes,
} from './snapshot-codec';
import {
  decodeRegistrySnapshotDescriptorWire,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from './snapshot-descriptor';
import {
  decodeRegistryAvailablePackage,
  decodeRegistryIndexVersionedWire,
  type RegistryAvailablePackageReleaseV2,
  type RegistryAvailablePackageV2,
  type RegistryIndex,
  type RegistryIndexWireSchemaVersion,
} from './snapshot-index';
import {
  decodeReleaseDocumentWire,
  decodeReleaseDocumentVersionedWire,
  releaseDocumentAssetEntries,
  type ReleaseDocument,
  type ReleaseDocumentWireSchemaVersion,
} from './release-document';

export type RegistrySnapshotLinkageFailure =
  | 'package-release-not-found'
  | 'package-identity-mismatch'
  | 'release-presentation-mismatch'
  | 'artifact-identity-mismatch'
  | 'relations-mismatch'
  | 'counts-mismatch'
  | 'asset-locator-mismatch';

export class RegistrySnapshotLinkageVerificationError extends Error {
  readonly code = 'REGISTRY_SNAPSHOT_LINKAGE_INVALID' as const;

  constructor(readonly reason: RegistrySnapshotLinkageFailure) {
    super(`RegistrySnapshot content linkage failed: ${reason}`);
    this.name = 'RegistrySnapshotLinkageVerificationError';
  }
}

export type VerifiedRegistryIndex = VerifiedRegistryVersionedCanonicalWireBytes<
  RegistryIndexWireSchemaVersion,
  RegistryIndex
>;

const verifiedRegistryIndexCapabilities = new WeakSet<object>();

export class VerifiedRegistryIndexRequiredError extends Error {
  readonly code = 'VERIFIED_REGISTRY_INDEX_REQUIRED' as const;

  constructor() {
    super('A verified Registry Index capability is required');
    this.name = 'VerifiedRegistryIndexRequiredError';
  }
}

/**
 * O(1) proof check for Index values issued by this realm's canonical verifier.
 * It deliberately reads no caller-controlled fields or byte getters.
 */
export function requireVerifiedRegistryIndex(
  input: unknown,
): VerifiedRegistryIndex {
  if (
    typeof input !== 'object'
    || input === null
    || !verifiedRegistryIndexCapabilities.has(input)
  ) {
    throw new VerifiedRegistryIndexRequiredError();
  }
  return input as VerifiedRegistryIndex;
}

export async function decodeRegistrySnapshotDescriptorCanonicalBytesV1(
  bytes: Uint8Array,
): Promise<VerifiedRegistryCanonicalWireBytes<RegistrySnapshotDescriptorWireV1>> {
  return verifyRegistryCanonicalWireBytes({
    lineage: 'snapshot-descriptor',
    currentSchemaVersion: RegistrySnapshotDescriptorSchemaVersion,
    schema: registrySnapshotDescriptorWireSchemaV1,
    bytes,
    maxCanonicalByteLength: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  });
}

/**
 * Binds raw canonical Index bytes to the already decoded descriptor identity.
 * Signature trust and freshness are deliberately separate caller-owned gates.
 */
export async function verifyRegistryIndexBytesAgainstDescriptorV1(
  descriptorInput: unknown,
  bytes: Uint8Array,
): Promise<VerifiedRegistryIndex> {
  const descriptor = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  return verifyRegistryIndexCanonicalBytes(bytes, {
    byteLength: descriptor.indexByteLength,
    sha256: descriptor.indexSha256,
  });
}

export async function verifyRegistryIndexCanonicalBytes(
  bytes: Uint8Array,
  expectedIdentity?: Readonly<{
    byteLength: number;
    sha256: string;
  }>,
): Promise<VerifiedRegistryIndex> {
  const verified = await verifyRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index',
    decode: decodeRegistryIndexVersionedWire,
    bytes,
    maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    expectedIdentity,
  });
  verifiedRegistryIndexCapabilities.add(verified);
  return verified;
}

function fail(reason: RegistrySnapshotLinkageFailure): never {
  throw new RegistrySnapshotLinkageVerificationError(reason);
}

function canonicalValuesEqual(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function findIndexRelease(
  pkg: RegistryAvailablePackageV2,
  releaseVersion: string,
): RegistryAvailablePackageReleaseV2 {
  const release = pkg.releases.find(({ version }) => version === releaseVersion);
  if (!release) fail('package-release-not-found');
  return release;
}

function expectedPackageIdentity(
  pkg: RegistryAvailablePackageV2,
  release: RegistryAvailablePackageReleaseV2,
) {
  const shared = {
    type: pkg.type,
    id: pkg.packageId,
    name: pkg.packageId.slice(pkg.type === 'dlc' ? 'dlc:'.length : 'mod:'.length),
    version: release.version,
    displayName: release.displayName,
  } as const;
  return pkg.type === 'mod'
    ? { ...shared, publisherId: pkg.publisher.publisherId }
    : shared;
}

function releaseDocumentCounts(document: ReleaseDocument) {
  let worldbookEntries = 0;
  let characterEntries = 0;
  let regexEntries = 0;
  for (const entry of Object.values(document.entries)) {
    if (entry.type === 'worldbook') worldbookEntries += 1;
    else if (entry.type === 'character') characterEntries += 1;
    else regexEntries += 1;
  }
  return {
    dependencies: Object.keys(document.dependencies).length,
    conflicts: Object.keys(document.conflicts).length,
    worldbookEntries,
    characterEntries,
    regexEntries,
    openingPresets: Object.keys(document.openingPresets).length,
    styles: Object.keys(document.styles).length,
    assets: Object.keys(document.assets).length,
  } as const;
}

/** Decodes external wires once; normalized historical data is not a new wire representation. */
export function assertReleaseDocumentMatchesIndexReleaseV1(
  packageInput: unknown,
  releaseVersion: string,
  documentInput: unknown,
) {
  return assertDecodedReleaseDocumentMatchesIndexRelease(
    decodeRegistryAvailablePackage(packageInput),
    releaseVersion,
    decodeReleaseDocumentWire(documentInput),
  );
}

function assertDecodedReleaseDocumentMatchesIndexRelease(
  pkg: RegistryAvailablePackageV2,
  releaseVersion: string,
  document: ReleaseDocument,
): Readonly<{
  package: RegistryAvailablePackageV2;
  release: RegistryAvailablePackageReleaseV2;
  document: ReleaseDocument;
}> {
  const release = findIndexRelease(pkg, releaseVersion);

  if (!canonicalValuesEqual(document.package, expectedPackageIdentity(pkg, release))) {
    fail('package-identity-mismatch');
  }
  if (
    document.summary !== release.summary
    || !canonicalValuesEqual(document.tags, release.tags)
    || document.package.displayName !== release.displayName
  ) {
    fail('release-presentation-mismatch');
  }
  const releaseArtifactIdentity = {
    sha256: release.artifact.sha256,
    byteLength: release.artifact.byteLength,
    mediaType: release.artifact.mediaType,
  };
  if (!canonicalValuesEqual(document.artifact, releaseArtifactIdentity)) {
    fail('artifact-identity-mismatch');
  }
  if (
    !canonicalValuesEqual(document.dependencies, release.dependencies)
    || !canonicalValuesEqual(document.conflicts, release.conflicts)
  ) {
    fail('relations-mismatch');
  }
  if (!canonicalValuesEqual(releaseDocumentCounts(document), release.counts)) {
    fail('counts-mismatch');
  }

  const documentLocator = parseRegistryReleaseLocatorPathnameV1(
    release.releaseDocument.pathname,
  );
  for (const [, asset] of releaseDocumentAssetEntries(document)) {
    const assetLocator = parseRegistryReleaseLocatorPathnameV1(asset.pathname);
    if (
      !assetLocator
      || assetLocator.packageRecordId !== documentLocator?.packageRecordId
      || assetLocator.version !== release.version
      || assetLocator.assetSha256 !== asset.sha256
    ) {
      fail('asset-locator-mismatch');
    }
  }

  return Object.freeze({ package: pkg, release, document });
}

/**
 * Verifies raw ReleaseDocument identity from the Index before strict decoding,
 * then cross-checks every duplicated release fact.
 */
export async function verifyReleaseDocumentBytesAgainstIndexReleaseV1(
  packageInput: unknown,
  releaseVersion: string,
  bytes: Uint8Array,
): Promise<VerifiedRegistryCanonicalWireBytes<ReleaseDocument>> {
  const pkg = decodeRegistryAvailablePackage(packageInput);
  const release = findIndexRelease(pkg, releaseVersion);
  const verified = await verifyRegistryVersionedCanonicalWireBytes<
    ReleaseDocumentWireSchemaVersion,
    ReleaseDocument
  >({
    lineage: 'release-document',
    decode: decodeReleaseDocumentVersionedWire,
    bytes,
    maxCanonicalByteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
    expectedIdentity: {
      byteLength: release.releaseDocument.byteLength,
      sha256: release.releaseDocument.sha256,
    },
  });
  assertDecodedReleaseDocumentMatchesIndexRelease(pkg, releaseVersion, verified.current);
  return Object.freeze({
    wire: verified.current,
    identity: verified.identity,
  });
}
