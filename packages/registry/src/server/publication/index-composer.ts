import 'server-only';

import { isCardOwner } from '@daoyuan/content/workshop-identity';

import { canonicalJsonEquals, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';
import { z } from 'zod';

import { publishedCardManifestSchema, type PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { workshopEntryKindsAt } from '@daoyuan/domain/entry-content';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  encodeRegistryIndexWireAt,
  encodeVerifiedRegistryIndex,
  identifyRegistryIndex,
  isRegistryEntryCountKey,
  registryIndexWireSchemaV1,
  decodeRegistryAvailablePackage,
  registryWithdrawnPackageSchemaV2,
  RegistryIndexSchemaVersion,
  projectRegistryWithdrawnPackageV1,
  type RegistryAvailablePackageV6,
  type RegistryIndex,
  type RegistryPackageV6,
  parseRegistryReleaseLocatorPathnameV1,
  verifyRegistryIndexCanonicalBytes,
  type VerifiedRegistryIndex,
  type RegistryCanonicalIdentity,
} from '@daoyuan/domain/registry/snapshot';
import { identifyOpeningDirectory, openingDirectoryLocator, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryPackageRestoredMutationV5,
  type RegistryPackageWithdrawnMutationV2,
  type RegistryPublisherProfileChangedMutationV2,
  type RegistryReleasePublishedMutationV5,
  type RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  diffRegistryIndexProjections,
  unchangedRegistryIndexProjections,
  type RegistryIndexProjectionChange,
} from '@daoyuan/registry/domain/index-projection-change';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

const registryReleaseExecutionIdentitySchemaV1 = z.strictObject({
  releasePublicationId: z.uuidv7(),
  plannedReleaseId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  version: packageVersionSchema,
});

type RegistryReleaseExecutionIdentityV1 = z.infer<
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

type RegistryIndexBootstrapInputV1 = Readonly<{
  cardManifests: readonly unknown[];
  packages: readonly unknown[];
}>;

type RegistryIndexBootstrapBaseV1 = Readonly<{
  kind: 'bootstrap';
  verifiedIndex: VerifiedRegistryIndex;
}>;

type RegistryIndexCompositionInputV1 = Readonly<{
  base: RegistryIndexCompositionBaseV1;
  sourceEnvelope: unknown;
  expectedReleaseExecutionIdentity: RegistryReleaseExecutionIdentityV1 | null;
  /**
   * `previous` is the verified Index `index` overlays with what the overlay changed, or null for a
   * bootstrap base. A resolver may reuse what `previous.index` pins, but must return exactly the
   * directory of `index`.
   */
  resolveOpeningDirectory?: (index: RegistryIndex, previous: RegistryIndexCompositionPreviousV1 | null) => Promise<ResolvedOpeningDirectoryV1>;
  /** Recovery only: an existing building plan, never a new writer choice. */
  frozenIndexIdentity?: Pick<RegistryCanonicalIdentity, 'sha256' | 'byteLength'>;
}>;

export type ResolvedOpeningDirectoryV1 = Readonly<{
  directory: VerifiedOpeningDirectoryV1;
  /** True only when these exact bytes were just read back from their content address. */
  stored: boolean;
}>;

export type RegistryIndexCompositionPreviousV1 = Readonly<{
  index: RegistryIndex;
  change: RegistryIndexProjectionChange;
}>;

type MaterializedRegistryIndexMutationKind = Exclude<
  RegistrySnapshotPublicationSourceReadData['kind'],
  'snapshot_renewal'
>;

type RegistryIndexComposedPublicationV1 = Readonly<{
  kind: MaterializedRegistryIndexMutationKind;
  openingDirectory: VerifiedOpeningDirectoryV1 | null;
  /** The directory's object was read back during this composition, so it need not be written. */
  openingDirectoryStored: boolean;
  verifiedIndex: VerifiedRegistryIndex;
  /** What changed from the previous Index; null over a bootstrap base, where nothing is known unchanged. */
  change: RegistryIndexProjectionChange | null;
}>;

type RegistryIndexRenewalPublicationV1 = Readonly<{
  kind: 'snapshot_renewal';
  verifiedIndex: VerifiedRegistryIndex;
  change: RegistryIndexProjectionChange;
}>;

export type RegistryIndexPublicationCompositionV1 =
  | RegistryIndexComposedPublicationV1
  | RegistryIndexRenewalPublicationV1;

type RegistryIndexCompositionFailure =
  | 'invalid-source-envelope'
  | 'invalid-release-execution-identity'
  | 'unexpected-release-execution-identity'
  | 'bootstrap-catalog-invalid'
  | 'bootstrap-only-supports-release-published'
  | 'mutation-requires-previous-index'
  | 'renewal-index-identity-mismatch'
  | 'package-not-found'
  | 'release-not-found'
  | 'release-package-record-mismatch'
  | 'package-record-already-owned'
  | 'release-version-already-published'
  | 'release-version-not-newer'
  | 'restored-artifact-identity-mismatch'
  | 'restored-package-history-mismatch'
  | 'composed-index-invalid';

/** Stable and safe to persist: the message never contains source values. */
export class RegistryIndexCompositionError extends Error {
  readonly _tag = 'RegistryIndexCompositionError';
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
): readonly PublishedCardManifest[] {
  return Object.freeze(inputs
    .map((input) => publishedCardManifestSchema.parse(input))
    .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)));
}

function parseBootstrapPackages(
  inputs: readonly unknown[],
): readonly RegistryPackageV6[] {
  return Object.freeze(inputs
    .map((input) => {
      if (typeof input === 'object' && input !== null && 'availability' in input && input.availability === 'withdrawn') {
        return registryWithdrawnPackageSchemaV2.parse(input);
      }
      return decodeRegistryAvailablePackage(input);
    })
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

function parsePackageRecordId(release: RegistryAvailablePackageV6['releases'][number]): string {
  const locator = parseRegistryReleaseLocatorPathnameV1(
    release.releaseDocument.pathname,
  );
  if (!locator) fail('release-package-record-mismatch');
  return locator.packageRecordId;
}

function assertPackageRecord(
  pkg: RegistryAvailablePackageV6,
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
  mutation: RegistryReleasePublishedMutationV5,
): RegistryIndex {
  const incoming = mutation.package.publisher;
  if (incoming === null) return index;
  return {
    ...index,
    packages: index.packages.map((pkg): RegistryPackageV6 => (
      pkg.availability === 'available'
      && pkg.type === 'mod'
      && pkg.publisher.publisherId === incoming.publisherId
        ? { ...pkg, publisher: incoming }
        : pkg
    )),
  };
}

function targetHistoryWithoutNewRelease(
  mutation: RegistryReleasePublishedMutationV5,
): Extract<RegistryPackageV6, { availability: 'withdrawn' }> | null {
  const targetPackage = mutation.targetPackage;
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
  mutation: RegistryReleasePublishedMutationV5,
): RegistryIndex {
  // Submission admits no card-owned identity. The signed Index never carries a new one.
  if (isCardOwner(mutation.package.packageId)) fail('release-package-record-mismatch');
  const converged = convergePublisherProjection(previous, mutation);
  const targetPackage = mutation.targetPackage;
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
    packages.sort((left, right) => compareBinaryText(left.packageId, right.packageId));
  } else {
    const existing = packages[packageIndex];
    if (existing.availability === 'available'
      && canonicalJsonEquals(existing, targetPackage)) {
      return converged;
    }
    if (existing.releases.some(({ version }) => version === mutation.release.version)) {
      fail('release-version-already-published');
    }
    // Package authority (readPackageBase in drizzle-governance-producer.ts)
    // projects earlier releases from the newest succeeded source's
    // targetPackage. This match makes that target carry every published
    // release with its published tombstone fields, so relaxing it requires
    // revisiting that reader.
    const historicalTarget = targetHistoryWithoutNewRelease(mutation);
    if (historicalTarget === null) fail('restored-package-history-mismatch');
    const existingHistory = existing.availability === 'available'
      ? projectRegistryWithdrawnPackageV1(existing)
      : existing;
    if (!canonicalJsonEquals(existingHistory, historicalTarget)) {
      fail('restored-package-history-mismatch');
    }
    if (!semver.gt(mutation.release.version, existing.releases[0].version)) {
      fail('release-version-not-newer');
    }
    packages[packageIndex] = targetPackage;
  }
  return { ...converged, packages };
}

function overlayCardManifests(
  previous: RegistryIndex,
  cardManifests: readonly PublishedCardManifest[],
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

  if (isCardOwner(mutation.packageId)) fail('release-package-record-mismatch');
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

function overlayPackageTargetState(
  previous: RegistryIndex,
  mutation: RegistryPackageWithdrawnMutationV2 | RegistryPackageRestoredMutationV5,
): RegistryIndex {
  const targetPackage = mutation.package;
  if (targetPackage.availability === 'available' && isCardOwner(targetPackage.packageId)) fail('release-package-record-mismatch');
  const packageIndex = previous.packages.findIndex(
    (pkg) => pkg.packageId === targetPackage.packageId,
  );
  if (packageIndex < 0) fail('package-not-found');
  const existing = previous.packages[packageIndex];

  if (canonicalJsonEquals(existing, targetPackage)) {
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
    if (!canonicalJsonEquals(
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
    if (!canonicalJsonEquals(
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
  const packages = previous.packages.map((pkg): RegistryPackageV6 => {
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

const verifyComposedIndex = Effect.fn('registry.publication.verify-composed-index')(function* (
  input: RegistryIndex,
  kind: MaterializedRegistryIndexMutationKind,
  resolved: ResolvedOpeningDirectoryV1,
  change: RegistryIndexProjectionChange | null,
): Effect.fn.Return<RegistryIndexComposedPublicationV1, unknown> {
  const { directory: openingDirectory, stored: openingDirectoryStored } = resolved;
  const verifiedIndex = yield* encodeVerifiedIndex({
    ...input,
    openingDirectory: openingDirectoryLocator(openingDirectory),
  });
  return Object.freeze({ kind, openingDirectory, openingDirectoryStored, verifiedIndex, change });
});

/**
 * Index v1-v3 releases are entry-content 1 and are not down-level
 * registrations, so their frozen-plan candidates drop the tag and the zero
 * counts of later kinds here; a later tag or a counted later kind is kept and
 * cannot match any historical identity. Compact v4–v7 candidates use the
 * registered Index projections instead.
 */
function asEntryContentV1Index(index: RegistryIndex) {
  const historicalCounts = new Set(workshopEntryKindsAt(1).map((kind) => `${kind}Entries`));
  return {
    ...index,
    packages: index.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : {
      ...pkg,
      releases: pkg.releases.map(({ contentVersion, counts, ...release }) => ({
        ...release,
        ...(contentVersion === 1 ? {} : { contentVersion }),
        counts: Object.fromEntries(Object.entries(counts).filter(([key, count]) => (
          count !== 0 || !isRegistryEntryCountKey(key) || historicalCounts.has(key)
        ))) as typeof counts,
      })),
    }),
  };
}

function materializeRegistryIndex(
  buildInput: () => unknown,
  expectedIdentity?: Pick<RegistryCanonicalIdentity, 'sha256' | 'byteLength'>,
): Effect.Effect<VerifiedRegistryIndex, RegistryIndexCompositionError> {
  return Effect.suspend(() => {
    const canonical = new TextEncoder().encode(requireCanonicalJson(buildInput()));
    return awaitPort(verifyRegistryIndexCanonicalBytes(canonical, expectedIdentity));
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => new RegistryIndexCompositionError('composed-index-invalid', { cause: error })),
    Effect.withSpan('registry.publication.materialize-registry-index'),
  );
}

/** A new Index at the lowest version that represents it exactly, authenticated once. */
function encodeVerifiedIndex(index: RegistryIndex): Effect.Effect<VerifiedRegistryIndex, RegistryIndexCompositionError> {
  return portStep(() => encodeVerifiedRegistryIndex(index)).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => new RegistryIndexCompositionError('composed-index-invalid', { cause: error })),
    Effect.withSpan('registry.publication.encode-verified-index'),
  );
}

/**
 * The only raw Git/DB bootstrap boundary. Callers persist this verified base
 * and reuse it for retries instead of rebuilding from mutable catalog reads.
 */
export function composeRegistryBootstrapBaseV1(
  input: RegistryIndexBootstrapInputV1,
): Promise<RegistryIndexBootstrapBaseV1> {
  return runPromise(Effect.gen(function* () {
    const bootstrapIndex = createBootstrapIndex(input);
    const directory = yield* awaitPort(identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}}));
    const verifiedIndex = yield* encodeVerifiedIndex({
      ...bootstrapIndex,
      openingDirectory: openingDirectoryLocator(directory),
    });
    return Object.freeze({ kind: 'bootstrap', verifiedIndex });
  }));
}

function renewVerifiedIndex(
  base: RegistryIndexCompositionBaseV1,
  source: Extract<RegistrySnapshotPublicationSourceReadData, {
    kind: 'snapshot_renewal';
  }>,
): RegistryIndexRenewalPublicationV1 {
  if (base.kind !== 'previous') fail('mutation-requires-previous-index');
  const { identity } = base.verifiedIndex;
  if (
    identity.sha256 !== source.indexIdentity.sha256
    || identity.byteLength !== source.indexIdentity.byteLength
  ) {
    fail('renewal-index-identity-mismatch');
  }
  return Object.freeze({
    kind: 'snapshot_renewal',
    verifiedIndex: base.verifiedIndex,
    change: unchangedRegistryIndexProjections,
  });
}

/** Applies exactly one frozen mutation to one verified or explicit bootstrap Index. */
export function composeRegistryIndexPublicationV1(
  input: RegistryIndexCompositionInputV1,
): Promise<RegistryIndexPublicationCompositionV1> {
  return runPromise(Effect.gen(function* () {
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
    const change = input.base.kind === 'previous' ? diffRegistryIndexProjections(previous, target) : null;
    const sourceVersion = z.object({ schemaVersion: z.number() }).parse(input.sourceEnvelope).schemaVersion;
    if (input.frozenIndexIdentity && sourceVersion === 1
      && target.packages.every(pkg => pkg.availability === 'withdrawn' || pkg.releases.every(release => release.counts.openingPresets === 0))) {
      // Built only for frozen replay: a fresh composition never reads it.
      const scriptlessTarget = asEntryContentV1Index(target);
      const historical = registryIndexWireSchemaV1.safeParse({
        schemaVersion: 1, cardManifests: scriptlessTarget.cardManifests,
        packages: scriptlessTarget.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : {
          ...pkg, releases: pkg.releases.map(release => {
            const counts: Partial<typeof release.counts> = { ...release.counts };
            delete counts.openingPresets;
            return { ...release, counts };
          }),
        }),
      });
      if (historical.success) {
        const identity = yield* awaitPort(identifyRegistryIndex(historical.data));
        if (identity.sha256 === input.frozenIndexIdentity.sha256 && identity.byteLength === input.frozenIndexIdentity.byteLength) {
          const verifiedIndex = yield* materializeRegistryIndex(() => historical.data, input.frozenIndexIdentity);
          return Object.freeze({ kind: source.kind, openingDirectory: null, openingDirectoryStored: false, verifiedIndex, change });
        }
      }
    }
    const resolved: ResolvedOpeningDirectoryV1 = input.resolveOpeningDirectory
      ? (yield* awaitPort(input.resolveOpeningDirectory(target, change === null ? null : { index: previous, change })))
      : { directory: yield* awaitPort(identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}})), stored: false };
    const openingDirectory = resolved.directory;
    if (!input.resolveOpeningDirectory && target.packages.some(pkg => pkg.availability === 'available' && pkg.releases.some(release => release.counts.openingPresets > 0))) fail('composed-index-invalid');
    if (input.frozenIndexIdentity !== undefined) {
      // A committed plan owns exact bytes. A historical source may already have
      // produced a current plan, so select by its persisted identity, not source version.
      const current = { ...target, openingDirectory: openingDirectoryLocator(openingDirectory) };
      const historical = { ...asEntryContentV1Index(target), openingDirectory: current.openingDirectory };
      // Try historical bytes before constructing compact wires: a compact
      // representation must not become a new prerequisite for recovering an
      // older frozen plan. Compact plans replay each registered version
      // exactly, never re-choosing: v4 also reproduces plans frozen before v5,
      // and v5 plans frozen before v6.
      const candidates: (() => unknown)[] = [() => ({ ...historical, schemaVersion: 3 })];
      if (sourceVersion <= 2) candidates.push(() => ({ ...historical, schemaVersion: 2 }));
      candidates.push(
        () => encodeRegistryIndexWireAt(4, current),
        () => encodeRegistryIndexWireAt(5, current),
        () => encodeRegistryIndexWireAt(6, current),
        () => encodeRegistryIndexWireAt(RegistryIndexSchemaVersion, current),
      );
      const causes: unknown[] = [];
      for (const candidate of candidates) {
        const attempt = yield* Effect.result(materializeRegistryIndex(candidate, input.frozenIndexIdentity));
        if (Result.isSuccess(attempt)) {
          return Object.freeze({ kind: source.kind, openingDirectory, openingDirectoryStored: resolved.stored, verifiedIndex: attempt.success, change });
        }
        // A different historical representation may own the frozen identity.
        const cause = attempt.failure;
        causes.push(cause.reason === 'composed-index-invalid' ? cause.cause : cause);
      }
      fail('composed-index-invalid', {
        cause: new AggregateError(causes, 'Frozen Registry Index representations did not match'),
      });
    }
    return yield* verifyComposedIndex(target, source.kind, resolved, change);
  }));
}
