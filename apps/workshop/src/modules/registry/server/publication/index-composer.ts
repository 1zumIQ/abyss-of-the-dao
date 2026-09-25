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
  identifyOpeningDirectory,
  openingDirectoryLocator,
  type VerifiedOpeningDirectoryV1,
  RegistryProtocolBudgetExceededError,
  assessRegistryIndexBudgetUsageV1,
  parseRegistryReleaseLocatorPathnameV1,
  registryAvailablePackageSchemaV3,
  registryCardManifestSchemaV1,
  identifyRegistryIndex,
  registryIndexWireSchemaV3,
  registryIndexWireSchemaV2,
  registryIndexWireSchemaV1,
  registryPackageSchemaV3,
  registryPackageSchemaV1,
  normalizeRegistryPackageV1,
  projectRegistryWithdrawnPackageV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryIndexCanonicalBytes,
  type RegistryAvailablePackageV3,
  type RegistryCardManifestV1,
  type RegistryIndexBudgetCountersV1,
  type RegistryIndexBudgetUsageV1,
  type RegistryIndex,
  type RegistryIndexWireV1,
  type RegistryIndexWireV2,
  type RegistryCanonicalIdentity,
  type RegistryPackageRestoredMutationV3,
  type RegistryPackageWithdrawnMutationV2,
  type RegistryPackageV3,
  type RegistryPublisherProfileChangedMutationV2,
  type RegistryReleasePublishedMutationV3,
  type RegistrySnapshotPublicationSourceReadData,
  type VerifiedRegistryIndex,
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
    verifiedIndex: VerifiedRegistryIndex;
  }>
  | Readonly<{
    kind: 'bootstrap';
    verifiedIndex: VerifiedRegistryIndex;
  }>;

export type RegistryIndexBootstrapInputV1 = Readonly<{
  cardManifests: readonly unknown[];
  packages: readonly unknown[];
}>;

export type RegistryIndexBootstrapBaseV1 = Readonly<{
  kind: 'bootstrap';
  verifiedIndex: VerifiedRegistryIndex;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>;

export type RegistryIndexCompositionInputV1 = Readonly<{
  base: RegistryIndexCompositionBaseV1;
  sourceEnvelope: unknown;
  expectedReleaseExecutionIdentity: RegistryReleaseExecutionIdentityV1 | null;
  resolveOpeningDirectory?: (index: RegistryIndex) => Promise<VerifiedOpeningDirectoryV1>;
  /** Recovery only: an existing V1 building plan, never a new writer choice. */
  frozenIndexIdentity?: Pick<RegistryCanonicalIdentity, 'sha256' | 'byteLength'>;
}>;

type MaterializedRegistryIndexMutationKind = Exclude<
  RegistrySnapshotPublicationSourceReadData['kind'],
  'snapshot_renewal'
>;

export type RegistryIndexComposedPublicationV1 = Readonly<{
  kind: MaterializedRegistryIndexMutationKind;
  openingDirectory: VerifiedOpeningDirectoryV1 | null;
  verifiedIndex: VerifiedRegistryIndex;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>;

export type RegistryIndexRenewalPublicationV1 = Readonly<{
  kind: 'snapshot_renewal';
  verifiedIndex: VerifiedRegistryIndex;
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
  | 'release-package-record-mismatch'
  | 'package-record-already-owned'
  | 'release-version-already-published'
  | 'release-version-not-newer'
  | 'restored-artifact-identity-mismatch'
  | 'restored-package-history-mismatch'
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

function parseBootstrapCardManifests(
  inputs: readonly unknown[],
): readonly RegistryCardManifestV1[] {
  return Object.freeze(inputs
    .map((input) => registryCardManifestSchemaV1.parse(input))
    .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)));
}

function parseBootstrapPackages(
  inputs: readonly unknown[],
): readonly RegistryPackageV3[] {
  return Object.freeze(inputs
    .map((input) => { const current = registryPackageSchemaV3.safeParse(input); return current.success ? current.data : normalizeRegistryPackageV1(registryPackageSchemaV1.parse(input)); })
    .sort((left, right) => compareBinaryText(left.packageId, right.packageId)));
}

function createBootstrapIndex(
  input: RegistryIndexBootstrapInputV1,
): RegistryIndex {
  try {
    const cardManifests = parseBootstrapCardManifests(input.cardManifests);
    if (cardManifests.length === 0) {
      fail('bootstrap-catalog-invalid');
    }
    const packages = parseBootstrapPackages(input.packages);
    return { schemaVersion: RegistryIndexSchemaVersion, cardManifests: [...cardManifests], packages: [...packages], openingDirectory: null };
  } catch (error) {
    if (error instanceof RegistryIndexCompositionError) throw error;
    fail('bootstrap-catalog-invalid', { cause: error });
  }
}

function requirePreviousIndex(
  base: RegistryIndexCompositionBaseV1,
): RegistryIndex {
  if (base.kind !== 'previous') fail('mutation-requires-previous-index');
  return base.verifiedIndex.current;
}

function parsePackageRecordId(release: RegistryAvailablePackageV3['releases'][number]): string {
  const locator = parseRegistryReleaseLocatorPathnameV1(
    release.releaseDocument.pathname,
  );
  if (!locator) fail('release-package-record-mismatch');
  return locator.packageRecordId;
}

function assertPackageRecord(
  pkg: RegistryAvailablePackageV3,
  packageRecordId: string,
): void {
  for (const release of pkg.releases) {
    if (parsePackageRecordId(release) !== packageRecordId) {
      fail('release-package-record-mismatch');
    }
  }
}

function assertPackageRecordNotOwnedByAnotherPackage(
  index: RegistryIndex,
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
  index: RegistryIndex,
  mutation: RegistryReleasePublishedMutationV3,
): RegistryIndex {
  const incoming = mutation.package.publisher;
  if (incoming === null) return index;
  return {
    ...index,
    packages: index.packages.map((pkg): RegistryPackageV3 => (
      pkg.availability === 'available'
      && pkg.type === 'mod'
      && pkg.publisher.publisherId === incoming.publisherId
        ? { ...pkg, publisher: incoming }
        : pkg
    )),
  };
}


function targetHistoryWithoutNewRelease(
  mutation: RegistryReleasePublishedMutationV3,
): Extract<RegistryPackageV3, { availability: 'withdrawn' }> | null {
  const targetPackage = registryAvailablePackageSchemaV3.parse(mutation.targetPackage);
  const releases = targetPackage.releases.filter(
    ({ version }) => version !== mutation.release.version,
  );
  if (releases.length === 0) return null;
  return projectRegistryWithdrawnPackageV1({
    ...targetPackage,
    releases,
  });
}

function overlayReleasePublished(
  previous: RegistryIndex,
  mutation: RegistryReleasePublishedMutationV3,
): RegistryIndex {
  const converged = convergePublisherProjection(previous, mutation);
  const targetPackage = registryAvailablePackageSchemaV3.parse(mutation.targetPackage);
  const packages = [...converged.packages];
  const packageIndex = packages.findIndex(
    (pkg) => pkg.packageId === mutation.package.packageId,
  );
  assertPackageRecordNotOwnedByAnotherPackage(
    converged,
    mutation.package.packageRecordId,
    mutation.package.packageId,
  );
  assertPackageRecord(targetPackage, mutation.package.packageRecordId);

  if (packageIndex < 0) {
    if (
      targetPackage.releases.length !== 1
      || targetPackage.releases[0].version !== mutation.release.version
    ) {
      fail('restored-package-history-mismatch');
    }
    packages.push(targetPackage);
  } else {
    const existing = packages[packageIndex];
    if (existing.availability === 'available'
      && exactPackageProjection(existing, targetPackage)) {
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
    packages[packageIndex] = targetPackage;
  }

  packages.sort((left, right) => compareBinaryText(left.packageId, right.packageId));
  return { ...converged, packages };
}

function overlayCardManifests(
  previous: RegistryIndex,
  cardManifests: readonly RegistryCardManifestV1[],
): RegistryIndex {
  return {
    ...previous,
    cardManifests: [...cardManifests]
      .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)),
  };
}

function overlayReleaseAvailability(
  previous: RegistryIndex,
  mutation: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'release_yanked' | 'release_restored';
  }> & Readonly<{ availabilityUpdatedAt: string }>,
): RegistryIndex {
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
            artifact: release.artifact,
          }
        : candidate
    )),
  };
  return { ...previous, packages };
}

function exactPackageProjection(
  left: RegistryPackageV3,
  right: RegistryPackageV3,
): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function overlayPackageTargetState(
  previous: RegistryIndex,
  mutation: RegistryPackageWithdrawnMutationV2 | RegistryPackageRestoredMutationV3,
): RegistryIndex {
  const targetPackage = mutation.package.availability === 'available'
    ? registryAvailablePackageSchemaV3.parse(mutation.package)
    : mutation.package;
  const packageIndex = previous.packages.findIndex(
    (pkg) => pkg.packageId === targetPackage.packageId,
  );
  if (packageIndex < 0) fail('package-not-found');
  const existing = previous.packages[packageIndex];

  if (exactPackageProjection(existing, targetPackage)) {
    if (targetPackage.availability === 'available') {
      assertPackageRecord(targetPackage, mutation.packageRecordId);
    }
    return previous;
  }

  if (targetPackage.availability === 'withdrawn') {
    if (existing.availability !== 'available') {
      fail('restored-package-history-mismatch');
    }
    assertPackageRecord(existing, mutation.packageRecordId);
    if (!exactPackageProjection(
      projectRegistryWithdrawnPackageV1(existing),
      targetPackage,
    )) {
      fail('restored-package-history-mismatch');
    }
  } else {
    assertPackageRecordNotOwnedByAnotherPackage(
      previous,
      mutation.packageRecordId,
      targetPackage.packageId,
    );
    assertPackageRecord(targetPackage, mutation.packageRecordId);
    const existingHistory = existing.availability === 'available'
      ? projectRegistryWithdrawnPackageV1(existing)
      : existing;
    if (!exactPackageProjection(
      existingHistory,
      projectRegistryWithdrawnPackageV1(targetPackage),
    )) {
      fail('restored-package-history-mismatch');
    }
  }

  const packages = [...previous.packages];
  packages[packageIndex] = targetPackage;
  return { ...previous, packages };
}

function overlayPublisherProfile(
  previous: RegistryIndex,
  mutation: RegistryPublisherProfileChangedMutationV2,
): RegistryIndex {
  const packages = previous.packages.map((pkg): RegistryPackageV3 => {
    if (
      pkg.availability !== 'available'
      || pkg.type !== 'mod'
      || pkg.publisher.publisherId !== mutation.publisherId
    ) return pkg;
    return { ...pkg, publisher: mutation.publisher };
  });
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
  previous: RegistryIndex,
  source: Exclude<RegistrySnapshotPublicationSourceReadData, {
    kind: 'snapshot_renewal';
  }>,
): RegistryIndex {
  switch (source.kind) {
    case 'release_published':
      return overlayReleasePublished(previous, source);
    case 'card_manifests_changed':
      return overlayCardManifests(previous, source.cardManifests);
    case 'release_yanked':
    case 'release_restored':
      return overlayReleaseAvailability(previous, source);
    case 'package_withdrawn':
    case 'package_restored':
      return overlayPackageTargetState(previous, source);
    case 'publisher_profile_changed':
      return overlayPublisherProfile(previous, source);
  }
}

function assertPrecompressionBudgets(index: RegistryIndex | RegistryIndexWireV1 | RegistryIndexWireV2): Readonly<{
  canonical: Uint8Array;
  counters: Omit<RegistryIndexBudgetCountersV1, 'indexBrotliBytes'>;
}> {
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
  return {
    canonical: bytes,
    counters: {
      indexCanonicalBytes: bytes.byteLength,
      packages: index.packages.length,
      releases: releaseCount,
      releasesPerPackage,
      relationEdges,
      cardManifests: index.cardManifests.length,
    },
  };
}

async function verifyComposedIndex(
  input: RegistryIndex,
  kind: MaterializedRegistryIndexMutationKind,
  openingDirectory: VerifiedOpeningDirectoryV1,
): Promise<RegistryIndexComposedPublicationV1> {
  const materialized = await materializeRegistryIndex({...input, openingDirectory: openingDirectoryLocator(openingDirectory)});
  return Object.freeze({ kind, openingDirectory, ...materialized });
}

async function materializeRegistryIndex(
  input: RegistryIndex | RegistryIndexWireV1 | RegistryIndexWireV2,
  expectedIdentity?: Pick<RegistryCanonicalIdentity, 'sha256' | 'byteLength'>,
): Promise<Readonly<{
  verifiedIndex: VerifiedRegistryIndex;
  brotliBytes: Uint8Array;
  budgetUsage: RegistryIndexBudgetUsageV1;
}>> {
  try {
    const { canonical, counters } = assertPrecompressionBudgets(input);
    // The canonical-byte verifier validates the complete wire, including every
    // Index schema budget. Reuse the counters measured for those exact bytes.
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(canonical, expectedIdentity);
    const brotliBytes = Uint8Array.from(brotliCompressSync(canonical, {
      params: {
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: canonical.byteLength,
      },
    }));
    const budgetUsage = assessRegistryIndexBudgetUsageV1({
      ...counters,
      indexBrotliBytes: brotliBytes.byteLength,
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
  const bootstrapIndex = createBootstrapIndex(input);
  const directory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  const materialized = await materializeRegistryIndex({...bootstrapIndex, openingDirectory: openingDirectoryLocator(directory)});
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
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(
      identity.bytes,
      source.indexIdentity,
    );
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
    ? input.base.verifiedIndex.current
    : requirePreviousIndex(input.base);
  const target = overlayMutation(previous, source);
  const sourceVersion = z.object({ schemaVersion: z.number() }).parse(input.sourceEnvelope).schemaVersion;
  if (input.frozenIndexIdentity && sourceVersion === 1
    && target.packages.every(pkg => pkg.availability === 'withdrawn' || pkg.releases.every(release => release.counts.openingPresets === 0))) {
    const historical = registryIndexWireSchemaV1.safeParse({
      schemaVersion: 1, cardManifests: target.cardManifests,
      packages: target.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : {
        ...pkg, releases: pkg.releases.map(release => {
          const counts: Partial<typeof release.counts> = { ...release.counts };
          delete counts.openingPresets;
          return { ...release, counts };
        }),
      }),
    });
    if (historical.success) {
      const identity = await identifyRegistryIndex(historical.data);
      if (identity.sha256 === input.frozenIndexIdentity.sha256 && identity.byteLength === input.frozenIndexIdentity.byteLength) {
        const materialized = await materializeRegistryIndex(historical.data, input.frozenIndexIdentity);
        return Object.freeze({ kind: source.kind, openingDirectory: null, ...materialized });
      }
    }
  }
  const openingDirectory = input.resolveOpeningDirectory
    ? await input.resolveOpeningDirectory(target)
    : await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  if (!input.resolveOpeningDirectory && target.packages.some(pkg => pkg.availability === 'available' && pkg.releases.some(release => release.counts.openingPresets > 0))) fail('composed-index-invalid');
  if (input.frozenIndexIdentity !== undefined) {
    // A committed plan owns exact bytes. A historical source may already have
    // produced a current plan, so select by its persisted identity, not source version.
    const current = { ...target, openingDirectory: openingDirectoryLocator(openingDirectory) };
    const candidates: unknown[] = [current];
    if (sourceVersion <= 2) candidates.push({ ...current, schemaVersion: 2 });
    for (const candidate of candidates) {
      const parsed = z.union([registryIndexWireSchemaV3, registryIndexWireSchemaV2, registryIndexWireSchemaV1]).safeParse(candidate);
      if (!parsed.success) continue;
      const identity = await identifyRegistryIndex(parsed.data);
      if (identity.sha256 !== input.frozenIndexIdentity.sha256 || identity.byteLength !== input.frozenIndexIdentity.byteLength) continue;
      const materialized = await materializeRegistryIndex(parsed.data, input.frozenIndexIdentity);
      return Object.freeze({ kind: source.kind, openingDirectory: parsed.data.schemaVersion === 1 ? null : openingDirectory, ...materialized });
    }
    fail('composed-index-invalid');
  }
  return verifyComposedIndex(target, source.kind, openingDirectory);
}
