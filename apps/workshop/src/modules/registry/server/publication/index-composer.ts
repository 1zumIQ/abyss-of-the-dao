import 'server-only';

import {
  constants as zlibConstants,
  brotliCompressSync,
} from 'node:zlib';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';
import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELATION_EDGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RegistryIndexSchemaVersion,
  RegistryProtocolBudgetExceededError,
  decodeRegistryIndexWire,
  inspectRegistryIndexBudgetsV1,
  parseRegistryReleaseLocatorPathnameV1,
  registryCardManifestSchemaV1,
  registryIndexWireSchemaV1,
  registryPackageSchemaV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryCanonicalWireBytes,
  type RegistryAvailablePackageV1,
  type RegistryCardManifestV1,
  type RegistryIndexBudgetUsageV1,
  type RegistryIndexWireV1,
  type RegistryPackageRestoredMutationV1,
  type RegistryPackageRestoredMutationV2,
  type RegistryPackageWithdrawnMutationV2,
  type RegistryPackageV1,
  type RegistryPublisherProfileChangedMutationV1,
  type RegistryPublisherProfileChangedMutationV2,
  type RegistryReleasePublishedMutationV1,
  type RegistryReleasePublishedMutationV2,
  type RegistryReleaseRestoredMutationV1,
  type RegistryReleaseYankedMutationV1,
  type RegistrySnapshotPublicationSourceReadData,
  type VerifiedRegistryCanonicalWireBytes,
} from '@/modules/registry/domain';
import { compareBinaryText } from '@/modules/resolution/domain';

const registryReleaseExecutionIdentitySchemaV1 = z.strictObject({
  releasePublicationId: z.uuidv7(),
  plannedReleaseId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  version: packageVersionSchema,
});

export type RegistryReleaseExecutionIdentityV1 = z.infer<
  typeof registryReleaseExecutionIdentitySchemaV1
>;

export type RegistryIndexCompositionBaseV1 =
  | Readonly<{
    kind: 'previous';
    verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
  }>
  | Readonly<{
    kind: 'bootstrap';
    verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
  }>;

export type RegistryIndexBootstrapInputV1 = Readonly<{
  cardManifests: readonly unknown[];
  packages: readonly unknown[];
}>;

export type RegistryIndexBootstrapBaseV1 = Readonly<{
  kind: 'bootstrap';
  verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>;

export type RegistryIndexCompositionInputV1 = Readonly<{
  base: RegistryIndexCompositionBaseV1;
  sourceEnvelope: unknown;
  expectedReleaseExecutionIdentity: RegistryReleaseExecutionIdentityV1 | null;
}>;

type MaterializedRegistryIndexMutationKind = Exclude<
  RegistrySnapshotPublicationSourceReadData['kind'],
  'snapshot_renewal'
>;

export type RegistryIndexComposedPublicationV1 = Readonly<{
  kind: MaterializedRegistryIndexMutationKind;
  verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>;

export type RegistryIndexRenewalPublicationV1 = Readonly<{
  kind: 'snapshot_renewal';
  verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
}>;

export type RegistryIndexPublicationCompositionV1 =
  | RegistryIndexComposedPublicationV1
  | RegistryIndexRenewalPublicationV1;

export type RegistryIndexCompositionFailure =
  | 'invalid-source-envelope'
  | 'invalid-release-execution-identity'
  | 'unexpected-release-execution-identity'
  | 'bootstrap-catalog-invalid'
  | 'bootstrap-only-supports-release-published'
  | 'mutation-requires-previous-index'
  | 'renewal-index-identity-mismatch'
  | 'renewal-index-invalid'
  | 'package-not-found'
  | 'release-not-found'
  | 'release-package-withdrawn'
  | 'release-package-identity-mismatch'
  | 'release-package-record-mismatch'
  | 'package-record-already-owned'
  | 'release-version-already-published'
  | 'release-version-not-newer'
  | 'release-availability-transition-invalid'
  | 'restored-artifact-identity-mismatch'
  | 'package-availability-transition-invalid'
  | 'restored-package-history-mismatch'
  | 'publisher-profile-not-found'
  | 'composed-index-budget-exceeded'
  | 'composed-index-invalid';

/** Stable and safe to persist: the message never contains source values. */
export class RegistryIndexCompositionError extends Error {
  readonly code = 'REGISTRY_INDEX_COMPOSITION_INVALID' as const;

  constructor(
    readonly reason: RegistryIndexCompositionFailure,
    options?: ErrorOptions,
  ) {
    super(`Registry Index composition failed: ${reason}`, options);
    this.name = 'RegistryIndexCompositionError';
  }
}

function fail(
  reason: RegistryIndexCompositionFailure,
  options?: ErrorOptions,
): never {
  throw new RegistryIndexCompositionError(reason, options);
}

function publisherMatches(
  left: RegistryAvailablePackageV1['publisher'],
  right: RegistryAvailablePackageV1['publisher'],
): boolean {
  if (left === null || right === null) return left === right;
  return left.publisherId === right.publisherId
    && left.currentDisplayName === right.currentDisplayName
    && left.currentAvatarUrl === right.currentAvatarUrl;
}

function parseBootstrapCardManifests(
  inputs: readonly unknown[],
): readonly RegistryCardManifestV1[] {
  return Object.freeze(inputs
    .map((input) => registryCardManifestSchemaV1.parse(input))
    .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)));
}

function parseBootstrapPackages(
  inputs: readonly unknown[],
): readonly RegistryPackageV1[] {
  return Object.freeze(inputs
    .map((input) => registryPackageSchemaV1.parse(input))
    .sort((left, right) => compareBinaryText(left.packageId, right.packageId)));
}

function createBootstrapIndex(
  input: RegistryIndexBootstrapInputV1,
): RegistryIndexWireV1 {
  try {
    const cardManifests = parseBootstrapCardManifests(input.cardManifests);
    if (cardManifests.length === 0) {
      fail('bootstrap-catalog-invalid');
    }
    const packages = parseBootstrapPackages(input.packages);
    return decodeRegistryIndexWire({
      schemaVersion: RegistryIndexSchemaVersion,
      cardManifests,
      packages,
    });
  } catch (error) {
    if (error instanceof RegistryIndexCompositionError) throw error;
    fail('bootstrap-catalog-invalid', { cause: error });
  }
}

function requirePreviousIndex(
  base: RegistryIndexCompositionBaseV1,
): RegistryIndexWireV1 {
  if (base.kind !== 'previous') fail('mutation-requires-previous-index');
  return base.verifiedIndex.wire;
}

function parsePackageRecordId(release: RegistryAvailablePackageV1['releases'][number]): string {
  const locator = parseRegistryReleaseLocatorPathnameV1(
    release.releaseDocument.pathname,
  );
  if (!locator) fail('release-package-record-mismatch');
  return locator.packageRecordId;
}

function assertPackageRecord(
  pkg: RegistryAvailablePackageV1,
  packageRecordId: string,
): void {
  for (const release of pkg.releases) {
    if (parsePackageRecordId(release) !== packageRecordId) {
      fail('release-package-record-mismatch');
    }
  }
}

function assertPackageRecordNotOwnedByAnotherPackage(
  index: RegistryIndexWireV1,
  packageRecordId: string,
  packageId: string,
): void {
  for (const pkg of index.packages) {
    if (pkg.availability !== 'available' || pkg.packageId === packageId) continue;
    for (const release of pkg.releases) {
      if (parsePackageRecordId(release) === packageRecordId) {
        fail('package-record-already-owned');
      }
    }
  }
}

function convergePublisherProjection(
  index: RegistryIndexWireV1,
  mutation: RegistryReleasePublishedMutationV2,
): RegistryIndexWireV1 {
  const incoming = mutation.package.publisher;
  if (incoming === null) return index;
  return {
    ...index,
    packages: index.packages.map((pkg): RegistryPackageV1 => (
      pkg.availability === 'available'
      && pkg.type === 'mod'
      && pkg.publisher.publisherId === incoming.publisherId
        ? { ...pkg, publisher: incoming }
        : pkg
    )),
  };
}

function assertPublisherProjectionIsCurrent(
  index: RegistryIndexWireV1,
  mutation: RegistryReleasePublishedMutationV1,
): void {
  const incoming = mutation.package.publisher;
  if (incoming === null) return;
  for (const pkg of index.packages) {
    if (
      pkg.availability === 'available'
      && pkg.type === 'mod'
      && pkg.publisher.publisherId === incoming.publisherId
      && !publisherMatches(pkg.publisher, incoming)
    ) {
      fail('release-package-identity-mismatch');
    }
  }
}

function assertExistingPackageIdentity(
  existing: RegistryAvailablePackageV1,
  mutation: RegistryReleasePublishedMutationV1,
): void {
  if (
    existing.type !== mutation.package.type
    || !publisherMatches(existing.publisher, mutation.package.publisher)
  ) {
    fail('release-package-identity-mismatch');
  }
  assertPackageRecord(existing, mutation.package.packageRecordId);
}

function createPackageProjection(
  mutation: RegistryReleasePublishedMutationV1,
): RegistryAvailablePackageV1 {
  const release = mutation.release;
  if (release.availability !== 'available') fail('invalid-source-envelope');
  if (mutation.package.type === 'dlc') {
    return {
      packageId: mutation.package.packageId,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [release],
    };
  }
  return {
    packageId: mutation.package.packageId,
    type: 'mod',
    availability: 'available',
    publisher: mutation.package.publisher,
    releases: [release],
  };
}

function overlayLegacyReleasePublished(
  previous: RegistryIndexWireV1,
  mutation: RegistryReleasePublishedMutationV1,
): RegistryIndexWireV1 {
  assertPublisherProjectionIsCurrent(previous, mutation);
  const packages: RegistryPackageV1[] = [...previous.packages];
  const packageIndex = packages.findIndex(
    (pkg) => pkg.packageId === mutation.package.packageId,
  );

  if (packageIndex < 0) {
    assertPackageRecordNotOwnedByAnotherPackage(
      previous,
      mutation.package.packageRecordId,
      mutation.package.packageId,
    );
    packages.push(createPackageProjection(mutation));
  } else {
    const existing = packages[packageIndex];
    if (existing.availability === 'withdrawn') fail('release-package-withdrawn');
    assertExistingPackageIdentity(existing, mutation);
    if (existing.releases.some(({ version }) => version === mutation.release.version)) {
      fail('release-version-already-published');
    }
    if (!semver.gt(mutation.release.version, existing.releases[0].version)) {
      fail('release-version-not-newer');
    }
    packages[packageIndex] = {
      ...existing,
      releases: [mutation.release, ...existing.releases],
    };
  }

  packages.sort((left, right) => compareBinaryText(left.packageId, right.packageId));
  return { ...previous, packages };
}

function targetHistoryWithoutNewRelease(
  mutation: RegistryReleasePublishedMutationV2,
): Extract<RegistryPackageV1, { availability: 'withdrawn' }> | null {
  const releases = mutation.targetPackage.releases.filter(
    ({ version }) => version !== mutation.release.version,
  );
  if (releases.length === 0) return null;
  return projectRegistryWithdrawnPackageV1({
    ...mutation.targetPackage,
    releases,
  });
}

function overlayCurrentReleasePublished(
  previous: RegistryIndexWireV1,
  mutation: RegistryReleasePublishedMutationV2,
): RegistryIndexWireV1 {
  const converged = convergePublisherProjection(previous, mutation);
  const packages = [...converged.packages];
  const packageIndex = packages.findIndex(
    (pkg) => pkg.packageId === mutation.package.packageId,
  );
  assertPackageRecordNotOwnedByAnotherPackage(
    converged,
    mutation.package.packageRecordId,
    mutation.package.packageId,
  );
  assertPackageRecord(mutation.targetPackage, mutation.package.packageRecordId);

  if (packageIndex < 0) {
    if (
      mutation.targetPackage.releases.length !== 1
      || mutation.targetPackage.releases[0].version !== mutation.release.version
    ) {
      fail('restored-package-history-mismatch');
    }
    packages.push(mutation.targetPackage);
  } else {
    const existing = packages[packageIndex];
    if (existing.availability === 'available'
      && exactPackageProjection(existing, mutation.targetPackage)) {
      return converged;
    }
    if (existing.releases.some(({ version }) => version === mutation.release.version)) {
      fail('release-version-already-published');
    }
    const historicalTarget = targetHistoryWithoutNewRelease(mutation);
    if (historicalTarget === null) fail('restored-package-history-mismatch');
    const existingHistory = existing.availability === 'available'
      ? projectRegistryWithdrawnPackageV1(existing)
      : existing;
    if (!exactPackageProjection(existingHistory, historicalTarget)) {
      fail('restored-package-history-mismatch');
    }
    if (!semver.gt(mutation.release.version, existing.releases[0].version)) {
      fail('release-version-not-newer');
    }
    packages[packageIndex] = mutation.targetPackage;
  }

  packages.sort((left, right) => compareBinaryText(left.packageId, right.packageId));
  return { ...converged, packages };
}

function overlayReleasePublished(
  previous: RegistryIndexWireV1,
  mutation: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'release_published';
  }>,
): RegistryIndexWireV1 {
  return 'targetPackage' in mutation
    ? overlayCurrentReleasePublished(previous, mutation)
    : overlayLegacyReleasePublished(previous, mutation);
}

function overlayCardManifests(
  previous: RegistryIndexWireV1,
  cardManifests: readonly RegistryCardManifestV1[],
): RegistryIndexWireV1 {
  return {
    ...previous,
    cardManifests: [...cardManifests]
      .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)),
  };
}

function findAvailablePackage(
  previous: RegistryIndexWireV1,
  packageId: string,
): Readonly<{ packageIndex: number; pkg: RegistryAvailablePackageV1 }> {
  const packageIndex = previous.packages.findIndex((pkg) => pkg.packageId === packageId);
  if (packageIndex < 0) fail('package-not-found');
  const pkg = previous.packages[packageIndex];
  if (pkg.availability !== 'available') fail('package-availability-transition-invalid');
  return { packageIndex, pkg };
}

function overlayReleaseAvailability(
  previous: RegistryIndexWireV1,
  mutation: RegistryReleaseYankedMutationV1 | RegistryReleaseRestoredMutationV1,
): RegistryIndexWireV1 {
  const existingPackage = previous.packages.find(
    (pkg) => pkg.packageId === mutation.packageId,
  );
  if (existingPackage === undefined) fail('package-not-found');
  if (existingPackage.availability === 'withdrawn') {
    const tombstone = existingPackage.releases.find(
      ({ version }) => version === mutation.version,
    );
    if (tombstone === undefined) fail('release-not-found');
    if (mutation.kind === 'release_restored') {
      const artifact = parseRegistryReleaseLocatorPathnameV1(
        mutation.artifactPathname,
      );
      if (artifact?.version !== mutation.version) {
        fail('restored-artifact-identity-mismatch');
      }
    }
    return previous;
  }
  const { packageIndex, pkg } = findAvailablePackage(previous, mutation.packageId);
  const releaseIndex = pkg.releases.findIndex(({ version }) => version === mutation.version);
  if (releaseIndex < 0) fail('release-not-found');
  const release = pkg.releases[releaseIndex];
  let replacement: RegistryAvailablePackageV1['releases'][number];

  if (mutation.kind === 'release_yanked') {
    if (release.availability !== 'available') {
      fail('release-availability-transition-invalid');
    }
    replacement = {
      ...release,
      availability: 'yanked',
      artifact: {
        sha256: release.artifact.sha256,
        byteLength: release.artifact.byteLength,
        mediaType: release.artifact.mediaType,
      },
    };
  } else {
    if (release.availability !== 'yanked') {
      fail('release-availability-transition-invalid');
    }
    const document = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    const artifact = parseRegistryReleaseLocatorPathnameV1(mutation.artifactPathname);
    if (
      artifact?.packageRecordId !== document?.packageRecordId
      || artifact?.version !== release.version
    ) {
      fail('restored-artifact-identity-mismatch');
    }
    replacement = {
      ...release,
      availability: 'available',
      artifact: { ...release.artifact, pathname: mutation.artifactPathname },
    };
  }

  const packages = [...previous.packages];
  packages[packageIndex] = {
    ...pkg,
    releases: pkg.releases.map((candidate, index) => (
      index === releaseIndex ? replacement : candidate
    )),
  };
  return { ...previous, packages };
}

function overlayCurrentReleaseAvailability(
  previous: RegistryIndexWireV1,
  mutation: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'release_yanked' | 'release_restored';
  }> & Readonly<{ availabilityUpdatedAt: string }>,
): RegistryIndexWireV1 {
  const existingPackage = previous.packages.find(
    (pkg) => pkg.packageId === mutation.packageId,
  );
  if (existingPackage === undefined) fail('package-not-found');
  if (existingPackage.availability === 'withdrawn') {
    const tombstone = existingPackage.releases.find(
      ({ version }) => version === mutation.version,
    );
    if (tombstone === undefined) fail('release-not-found');
    return previous;
  }
  const packageIndex = previous.packages.findIndex(
    (pkg) => pkg.packageId === mutation.packageId,
  );
  const releaseIndex = existingPackage.releases.findIndex(
    ({ version }) => version === mutation.version,
  );
  if (releaseIndex < 0) fail('release-not-found');
  const release = existingPackage.releases[releaseIndex];

  if (mutation.kind === 'release_yanked') {
    if (release.availability === 'yanked') return previous;
    const packages = [...previous.packages];
    packages[packageIndex] = {
      ...existingPackage,
      releases: existingPackage.releases.map((candidate, index) => (
        index === releaseIndex
          ? {
              ...release,
              availability: 'yanked' as const,
              artifact: {
                sha256: release.artifact.sha256,
                byteLength: release.artifact.byteLength,
                mediaType: release.artifact.mediaType,
              },
            }
          : candidate
      )),
    };
    return { ...previous, packages };
  }

  const document = parseRegistryReleaseLocatorPathnameV1(
    release.releaseDocument.pathname,
  );
  const artifact = parseRegistryReleaseLocatorPathnameV1(mutation.artifactPathname);
  if (
    artifact?.packageRecordId !== document?.packageRecordId
    || artifact?.version !== release.version
  ) {
    fail('restored-artifact-identity-mismatch');
  }
  if (release.availability === 'available') {
    if (release.artifact.pathname !== mutation.artifactPathname) {
      fail('restored-artifact-identity-mismatch');
    }
    return previous;
  }
  const packages = [...previous.packages];
  packages[packageIndex] = {
    ...existingPackage,
    releases: existingPackage.releases.map((candidate, index) => (
      index === releaseIndex
        ? {
            ...release,
            availability: 'available' as const,
            artifact: { ...release.artifact, pathname: mutation.artifactPathname },
          }
        : candidate
    )),
  };
  return { ...previous, packages };
}

function overlayPackageWithdrawn(
  previous: RegistryIndexWireV1,
  packageId: string,
  packageRecordId: string,
): RegistryIndexWireV1 {
  const { packageIndex, pkg } = findAvailablePackage(previous, packageId);
  assertPackageRecord(pkg, packageRecordId);
  const packages = [...previous.packages];
  packages[packageIndex] = {
    packageId: pkg.packageId,
    availability: 'withdrawn',
    releases: pkg.releases.map((release) => ({
      version: release.version,
      artifact: { sha256: release.artifact.sha256 },
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    })),
  };
  return { ...previous, packages };
}

export function projectRegistryWithdrawnPackageV1(
  pkg: RegistryAvailablePackageV1,
): Extract<RegistryPackageV1, { availability: 'withdrawn' }> {
  return {
    packageId: pkg.packageId,
    availability: 'withdrawn',
    releases: pkg.releases.map((release) => ({
      version: release.version,
      artifact: { sha256: release.artifact.sha256 },
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    })),
  };
}

function exactPackageProjection(
  left: RegistryPackageV1,
  right: RegistryPackageV1,
): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function overlayPackageTargetState(
  previous: RegistryIndexWireV1,
  mutation: RegistryPackageWithdrawnMutationV2 | RegistryPackageRestoredMutationV2,
): RegistryIndexWireV1 {
  const packageIndex = previous.packages.findIndex(
    (pkg) => pkg.packageId === mutation.package.packageId,
  );
  if (packageIndex < 0) fail('package-not-found');
  const existing = previous.packages[packageIndex];

  if (exactPackageProjection(existing, mutation.package)) {
    if (mutation.package.availability === 'available') {
      assertPackageRecord(mutation.package, mutation.packageRecordId);
    }
    return previous;
  }

  if (mutation.package.availability === 'withdrawn') {
    if (existing.availability !== 'available') {
      fail('restored-package-history-mismatch');
    }
    assertPackageRecord(existing, mutation.packageRecordId);
    if (!exactPackageProjection(
      projectRegistryWithdrawnPackageV1(existing),
      mutation.package,
    )) {
      fail('restored-package-history-mismatch');
    }
  } else {
    assertPackageRecordNotOwnedByAnotherPackage(
      previous,
      mutation.packageRecordId,
      mutation.package.packageId,
    );
    assertPackageRecord(mutation.package, mutation.packageRecordId);
    const existingHistory = existing.availability === 'available'
      ? projectRegistryWithdrawnPackageV1(existing)
      : existing;
    if (!exactPackageProjection(
      existingHistory,
      projectRegistryWithdrawnPackageV1(mutation.package),
    )) {
      fail('restored-package-history-mismatch');
    }
  }

  const packages = [...previous.packages];
  packages[packageIndex] = mutation.package;
  return { ...previous, packages };
}

function restoredHistoryMatches(
  withdrawn: Extract<RegistryPackageV1, { availability: 'withdrawn' }>,
  restored: RegistryAvailablePackageV1,
): boolean {
  return withdrawn.packageId === restored.packageId
    && withdrawn.releases.length === restored.releases.length
    && withdrawn.releases.every((release, index) => {
      const restoredRelease = restored.releases[index];
      return release.version === restoredRelease.version
        && release.artifact.sha256 === restoredRelease.artifact.sha256
        && requireCanonicalJson(release.dependencies)
          === requireCanonicalJson(restoredRelease.dependencies)
        && requireCanonicalJson(release.conflicts)
          === requireCanonicalJson(restoredRelease.conflicts);
    });
}

function overlayPackageRestored(
  previous: RegistryIndexWireV1,
  mutation: RegistryPackageRestoredMutationV1,
): RegistryIndexWireV1 {
  const packageIndex = previous.packages.findIndex(
    (pkg) => pkg.packageId === mutation.package.packageId,
  );
  if (packageIndex < 0) fail('package-not-found');
  const existing = previous.packages[packageIndex];
  if (existing.availability !== 'withdrawn') {
    fail('package-availability-transition-invalid');
  }
  if (!restoredHistoryMatches(existing, mutation.package)) {
    fail('restored-package-history-mismatch');
  }
  assertPackageRecordNotOwnedByAnotherPackage(
    previous,
    mutation.packageRecordId,
    mutation.package.packageId,
  );
  assertPackageRecord(mutation.package, mutation.packageRecordId);
  const packages = [...previous.packages];
  packages[packageIndex] = mutation.package;
  return { ...previous, packages };
}

function overlayPublisherProfile(
  previous: RegistryIndexWireV1,
  mutation: RegistryPublisherProfileChangedMutationV1
    | RegistryPublisherProfileChangedMutationV2,
): RegistryIndexWireV1 {
  let matched = false;
  const packages = previous.packages.map((pkg): RegistryPackageV1 => {
    if (
      pkg.availability !== 'available'
      || pkg.type !== 'mod'
      || pkg.publisher.publisherId !== mutation.publisherId
    ) return pkg;
    matched = true;
    return { ...pkg, publisher: mutation.publisher };
  });
  if (!matched && !('publicProjectionRevision' in mutation)) {
    fail('publisher-profile-not-found');
  }
  return { ...previous, packages };
}

function assertReleaseExecutionIdentity(
  expectedInput: RegistryReleaseExecutionIdentityV1 | null,
  source: RegistrySnapshotPublicationSourceReadData,
): void {
  if (source.kind !== 'release_published') {
    if (expectedInput !== null) fail('unexpected-release-execution-identity');
    return;
  }
  const expected = registryReleaseExecutionIdentitySchemaV1.safeParse(expectedInput);
  if (
    !expected.success
    || expected.data.releasePublicationId !== source.releasePublicationId
    || expected.data.plannedReleaseId !== source.plannedReleaseId
    || expected.data.packageRecordId !== source.package.packageRecordId
    || expected.data.version !== source.release.version
  ) {
    fail('invalid-release-execution-identity');
  }
}

function overlayMutation(
  previous: RegistryIndexWireV1,
  source: Exclude<RegistrySnapshotPublicationSourceReadData, {
    kind: 'snapshot_renewal';
  }>,
): RegistryIndexWireV1 {
  switch (source.kind) {
    case 'release_published':
      return overlayReleasePublished(previous, source);
    case 'card_manifests_changed':
      return overlayCardManifests(previous, source.cardManifests);
    case 'release_yanked':
    case 'release_restored':
      if (!('sourceSchemaVersion' in source)) {
        return overlayCurrentReleaseAvailability(previous, source);
      }
      return overlayReleaseAvailability(previous, source);
    case 'package_withdrawn':
      if (!('sourceSchemaVersion' in source)) {
        return overlayPackageTargetState(previous, source);
      }
      return overlayPackageWithdrawn(
        previous,
        source.packageId,
        source.packageRecordId,
      );
    case 'package_restored':
      if (!('sourceSchemaVersion' in source)) {
        return overlayPackageTargetState(previous, source);
      }
      return overlayPackageRestored(previous, source);
    case 'publisher_profile_changed':
      return overlayPublisherProfile(previous, source);
  }
}

function assertPrecompressionBudgets(index: RegistryIndexWireV1): Uint8Array {
  const releaseCount = index.packages.reduce(
    (count, pkg) => count + pkg.releases.length,
    0,
  );
  const releasesPerPackage = index.packages.reduce(
    (maximum, pkg) => Math.max(maximum, pkg.releases.length),
    0,
  );
  const relationEdges = index.packages.reduce(
    (count, pkg) => count + pkg.releases.reduce(
      (releaseCountValue, release) => releaseCountValue
        + Object.keys(release.dependencies).length
        + Object.keys(release.conflicts).length,
      0,
    ),
    0,
  );
  if (
    index.packages.length > REGISTRY_INDEX_MAX_PACKAGES
    || releaseCount > REGISTRY_INDEX_MAX_RELEASES
    || releasesPerPackage > REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE
    || relationEdges > REGISTRY_INDEX_MAX_RELATION_EDGES
    || index.cardManifests.length > REGISTRY_INDEX_MAX_CARD_MANIFESTS
  ) {
    fail('composed-index-budget-exceeded');
  }
  const bytes = new TextEncoder().encode(requireCanonicalJson(index));
  if (bytes.byteLength > REGISTRY_INDEX_MAX_CANONICAL_BYTES) {
    fail('composed-index-budget-exceeded');
  }
  return bytes;
}

async function verifyComposedIndex(
  input: RegistryIndexWireV1,
  kind: MaterializedRegistryIndexMutationKind,
): Promise<RegistryIndexComposedPublicationV1> {
  const materialized = await materializeRegistryIndex(input);
  return Object.freeze({ kind, ...materialized });
}

async function materializeRegistryIndex(
  input: RegistryIndexWireV1,
): Promise<Readonly<{
  verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>> {
  try {
    const canonical = assertPrecompressionBudgets(input);
    const encoded = registryIndexWireSchemaV1.parse(input);
    inspectRegistryIndexBudgetsV1(encoded, 0);
    const brotliBytes = Uint8Array.from(brotliCompressSync(canonical, {
      params: {
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: canonical.byteLength,
      },
    }));
    const budgetUsage = inspectRegistryIndexBudgetsV1(
      encoded,
      brotliBytes.byteLength,
    );
    const verifiedIndex = await verifyRegistryCanonicalWireBytes({
      lineage: 'registry-index',
      currentSchemaVersion: RegistryIndexSchemaVersion,
      schema: registryIndexWireSchemaV1,
      bytes: canonical,
      maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    });
    return Object.freeze({ verifiedIndex, brotliBytes, budgetUsage });
  } catch (error) {
    if (error instanceof RegistryIndexCompositionError) throw error;
    if (error instanceof RegistryProtocolBudgetExceededError) {
      fail('composed-index-budget-exceeded', { cause: error });
    }
    fail('composed-index-invalid', { cause: error });
  }
}

/**
 * The only raw Git/DB bootstrap boundary. Callers persist this verified base
 * and reuse it for retries instead of rebuilding from mutable catalog reads.
 */
export async function composeRegistryBootstrapBaseV1(
  input: RegistryIndexBootstrapInputV1,
): Promise<RegistryIndexBootstrapBaseV1> {
  const materialized = await materializeRegistryIndex(createBootstrapIndex(input));
  return Object.freeze({ kind: 'bootstrap', ...materialized });
}

async function renewVerifiedIndex(
  base: RegistryIndexCompositionBaseV1,
  source: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'snapshot_renewal';
  }>,
): Promise<RegistryIndexRenewalPublicationV1> {
  if (base.kind !== 'previous') fail('mutation-requires-previous-index');
  const { identity } = base.verifiedIndex;
  if (
    identity.sha256 !== source.indexIdentity.sha256
    || identity.byteLength !== source.indexIdentity.byteLength
  ) {
    fail('renewal-index-identity-mismatch');
  }
  try {
    const verifiedIndex = await verifyRegistryCanonicalWireBytes({
      lineage: 'registry-index',
      currentSchemaVersion: RegistryIndexSchemaVersion,
      schema: registryIndexWireSchemaV1,
      bytes: identity.bytes,
      maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
      expectedIdentity: source.indexIdentity,
    });
    inspectRegistryIndexBudgetsV1(verifiedIndex.wire, 0);
    return Object.freeze({ kind: 'snapshot_renewal', verifiedIndex });
  } catch (error) {
    fail('renewal-index-invalid', { cause: error });
  }
}

/** Applies exactly one frozen mutation to one verified or explicit bootstrap Index. */
export async function composeRegistryIndexPublicationV1(
  input: RegistryIndexCompositionInputV1,
): Promise<RegistryIndexPublicationCompositionV1> {
  let source: RegistrySnapshotPublicationSourceReadData;
  try {
    source = registrySnapshotPublicationSourceCodec.decode(input.sourceEnvelope).data;
  } catch (error) {
    fail('invalid-source-envelope', { cause: error });
  }
  assertReleaseExecutionIdentity(input.expectedReleaseExecutionIdentity, source);

  if (source.kind === 'snapshot_renewal') {
    return renewVerifiedIndex(input.base, source);
  }
  if (
    input.base.kind === 'bootstrap'
    && source.kind !== 'release_published'
    && source.kind !== 'card_manifests_changed'
  ) {
    fail('bootstrap-only-supports-release-published');
  }
  const previous = (
    source.kind === 'release_published'
    || source.kind === 'card_manifests_changed'
  )
    ? input.base.verifiedIndex.wire
    : requirePreviousIndex(input.base);
  return verifyComposedIndex(overlayMutation(previous, source), source.kind);
}
