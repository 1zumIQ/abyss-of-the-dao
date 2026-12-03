import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { workshopPackageNameOf } from '@daoyuan/content/workshop-identity';

import {
  parseRegistryImageLocatorPathname,
  parseRegistryReleaseLocatorPathnameV1,
} from './snapshot-common';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RegistrySnapshotDescriptorSchemaVersion,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from './authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  authenticateRegistryVersionedCanonicalWireBytes,
  verifyRegistryCanonicalWireBytes,
  verifyRegistryVersionedCanonicalWireBytes,
  type AuthenticatedRegistryWireBytes,
  type VerifiedRegistryCanonicalWireBytes,
  type VerifiedRegistryVersionedCanonicalWireBytes,
} from './snapshot-codec';
import { decodeRegistrySnapshotDescriptorWire } from './snapshot-descriptor';
import {
  decodeRegistryAvailablePackage,
  decodeRegistryIndexVersionedWire,
  type RegistryAvailablePackageReleaseV6,
  type RegistryAvailablePackageV6,
  type RegistryIndex,
  type RegistryIndexWireSchemaVersion,
} from './snapshot-index';
import {
  decodeReleaseDocumentWire,
  decodeReleaseDocumentVersionedWire,
  releaseDocumentAssetEntries,
  releaseDocumentCounts,
  type ReleaseDocument,
  type ReleaseDocumentWireSchemaVersion,
} from './release-document';

type RegistrySnapshotLinkageFailure =
  | 'package-release-not-found'
  | 'package-identity-mismatch'
  | 'release-presentation-mismatch'
  | 'artifact-identity-mismatch'
  | 'relations-mismatch'
  | 'counts-mismatch'
  | 'asset-locator-mismatch';

export class RegistrySnapshotLinkageVerificationError extends Error {
  readonly code = 'REGISTRY_SNAPSHOT_LINKAGE_INVALID' as const;

  constructor(readonly reason: RegistrySnapshotLinkageFailure, options?: ErrorOptions) {
    super(`RegistrySnapshot content linkage failed: ${reason}`, options);
    this.name = 'RegistrySnapshotLinkageVerificationError';
  }
}

export type VerifiedRegistryIndex = VerifiedRegistryVersionedCanonicalWireBytes<
  RegistryIndexWireSchemaVersion,
  RegistryIndex
>;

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
 * Binds raw canonical Index bytes to the already decoded descriptor identity:
 * the length and SHA-256 now, everything else in the synchronous `decode`.
 * Signature trust and freshness are deliberately separate caller-owned gates.
 */
export async function authenticateRegistryIndexBytesAgainstDescriptorV1(
  descriptorInput: unknown,
  bytes: Uint8Array,
): Promise<AuthenticatedRegistryWireBytes<VerifiedRegistryIndex>> {
  const descriptor = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  return authenticateRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index',
    decode: decodeRegistryIndexVersionedWire,
    bytes,
    maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    expectedIdentity: {
      byteLength: descriptor.indexByteLength,
      sha256: descriptor.indexSha256,
    },
  });
}

export async function verifyRegistryIndexBytesAgainstDescriptorV1(
  descriptorInput: unknown,
  bytes: Uint8Array,
): Promise<VerifiedRegistryIndex> {
  return (await authenticateRegistryIndexBytesAgainstDescriptorV1(descriptorInput, bytes)).decode();
}

export async function verifyRegistryIndexCanonicalBytes(
  bytes: Uint8Array,
  expectedIdentity?: Readonly<{
    byteLength: number;
    sha256: string;
  }>,
): Promise<VerifiedRegistryIndex> {
  return verifyRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index',
    decode: decodeRegistryIndexVersionedWire,
    bytes,
    maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    expectedIdentity,
  });
}

function fail(reason: RegistrySnapshotLinkageFailure): never {
  throw new RegistrySnapshotLinkageVerificationError(reason);
}

function canonicalValuesEqual(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function findIndexRelease(
  pkg: RegistryAvailablePackageV6,
  releaseVersion: string,
): RegistryAvailablePackageReleaseV6 {
  const release = pkg.releases.find(({ version }) => version === releaseVersion);
  if (!release) fail('package-release-not-found');
  return release;
}

function expectedPackageIdentity(
  pkg: RegistryAvailablePackageV6,
  release: RegistryAvailablePackageReleaseV6,
) {
  const shared = {
    type: pkg.type,
    id: pkg.packageId,
    name: workshopPackageNameOf(pkg.packageId),
    version: release.version,
    displayName: release.displayName,
  } as const;
  return pkg.type === 'mod'
    ? { ...shared, publisherId: pkg.publisher.publisherId }
    : shared;
}

type IndexReleaseSelection = Readonly<{
  pkg: RegistryAvailablePackageV6;
  release: RegistryAvailablePackageReleaseV6;
}>;

/**
 * True when every Index fact the ReleaseDocument cross-check reads is unchanged between two
 * selections of the same release, so a projection verified against `previous` holds for `next`.
 * Extend it whenever assertDecodedReleaseDocumentMatchesIndexRelease starts reading another fact.
 */
export function releaseDocumentLinkageUnchangedV1(
  previous: IndexReleaseSelection,
  next: IndexReleaseSelection,
): boolean {
  return canonicalValuesEqual(
    { package: expectedPackageIdentity(previous.pkg, previous.release), release: previous.release },
    { package: expectedPackageIdentity(next.pkg, next.release), release: next.release },
  );
}

/** Decodes external wires once; normalized historical data is not a new wire representation. */
export function assertReleaseDocumentMatchesIndexReleaseV1(
  packageInput: unknown,
  releaseVersion: string,
  documentInput: unknown,
) {
  const pkg = decodeRegistryAvailablePackage(packageInput);
  const document = decodeReleaseDocumentWire(documentInput);
  return assertDecodedReleaseDocumentMatchesIndexRelease(
    pkg,
    findIndexRelease(pkg, releaseVersion),
    document,
  );
}

function assertDecodedReleaseDocumentMatchesIndexRelease(
  pkg: RegistryAvailablePackageV6,
  release: RegistryAvailablePackageReleaseV6,
  document: ReleaseDocument,
): Readonly<{
  package: RegistryAvailablePackageV6;
  release: RegistryAvailablePackageReleaseV6;
  document: ReleaseDocument;
}> {
  if (!canonicalValuesEqual(document.package, expectedPackageIdentity(pkg, release))) {
    fail('package-identity-mismatch');
  }
  if (
    document.summary !== release.summary
    || !canonicalValuesEqual(document.tags, release.tags)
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
    // A release-keyed pathname names this release; a package-shared one names
    // only the package and content, which is all a v4 document signs.
    const assetLocator = parseRegistryImageLocatorPathname(asset.pathname);
    if (
      !assetLocator
      || assetLocator.packageRecordId !== documentLocator?.packageRecordId
      || (assetLocator.version !== null && assetLocator.version !== release.version)
      || assetLocator.assetSha256 !== asset.sha256
    ) {
      fail('asset-locator-mismatch');
    }
  }

  return Object.freeze({ package: pkg, release, document });
}

/**
 * Borrows the package from the already decoded Index, verifies the raw
 * ReleaseDocument identity before strict decoding, then cross-checks every
 * duplicated release fact.
 */
export async function verifyReleaseDocumentBytesAgainstIndexReleaseV1(
  pkg: RegistryAvailablePackageV6,
  releaseVersion: string,
  bytes: Uint8Array,
): Promise<VerifiedRegistryCanonicalWireBytes<ReleaseDocument>> {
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
  assertDecodedReleaseDocumentMatchesIndexRelease(pkg, release, verified.current);
  return Object.freeze({
    wire: verified.current,
    identity: verified.identity,
  });
}
