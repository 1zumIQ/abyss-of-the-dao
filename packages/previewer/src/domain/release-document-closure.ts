import { cardBundleRelease } from '@daoyuan/content/workshop-identity';
import {
  REGISTRY_BUDGET_WARNING_RATIO,
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  assertRegistryPreviewClosureBudgetUsageV1,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  type RegistryAvailablePackageV6,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  partitionPreviewReleaseEntries,
  localPreviewInstallableAddedEntryV1,
  type LocalPreviewInstallableAddedEntryV1 as InstallableReleaseEntry,
} from './release-entries';
import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
import { workshopReleaseInventoryEntryIds } from '@daoyuan/domain/entry-content/facts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { workshopTavernReleaseCoordinateKeyV1 as createReleaseKey } from '@daoyuan/domain/tavern';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';

import { pinnedRegistryLookupV1, type VerifiedPinnedRegistryIndexV1 } from './pinned-registry';

/**
 * The one closure budget a preview verifies. It derives from the Tavern host
 * protocol so a previewable installation is always appliable, and the view
 * model derives its budgets from it rather than carrying its own numbers.
 */
export const LOCAL_PREVIEW_CLOSURE_BUDGET_V1 = Object.freeze({
  releases: REGISTRY_PREVIEW_MAX_RELEASES,
  entries: REGISTRY_PREVIEW_MAX_ENTRIES,
  releaseDocumentBytes: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
} as const);

export const localPreviewClosureBudgetNamesV1 = [
  'releases',
  'entries',
  'releaseDocumentBytes',
] as const satisfies readonly (keyof typeof LOCAL_PREVIEW_CLOSURE_BUDGET_V1)[];

export type LocalPreviewClosureBudgetNameV1 =
  typeof localPreviewClosureBudgetNamesV1[number];

export type LocalPreviewClosureUsageV1 = Readonly<{
  releases: number;
  entries: number;
  releaseDocumentBytes: number;
}>;

/**
 * Dimensions at or above the shared warning ratio. This is the water level for
 * one check: it changes no behavior, it only makes "nearly full" observable
 * instead of discovering the limit through a hard failure.
 */
export function localPreviewClosureWatermarksV1(
  usage: LocalPreviewClosureUsageV1,
): readonly LocalPreviewClosureBudgetNameV1[] {
  return Object.freeze(localPreviewClosureBudgetNamesV1.filter((budgetName) => (
    usage[budgetName]
      >= LOCAL_PREVIEW_CLOSURE_BUDGET_V1[budgetName] * REGISTRY_BUDGET_WARNING_RATIO
  )));
}

export type ExactPackageReleaseSelectionV1 = Readonly<{
  packageId: string;
  version: string;
}>;

/** Raw bytes fetched by the caller from the selected release's authenticated locator. */
export type ExactReleaseDocumentBytesV1 = ExactPackageReleaseSelectionV1 & Readonly<{
  bytes: Uint8Array;
}>;

export type HydratedReleaseDocumentV1 = ExactPackageReleaseSelectionV1 & Readonly<{
  availability: 'available' | 'yanked';
  document: ReleaseDocument;
  /** Length of the exact Index-authenticated wire, available without copying it. */
  canonicalByteLength: number;
  /** A defensive view of the exact Index-authenticated canonical wire bytes. */
  canonicalBytes: Uint8Array;
}>;

type WithdrawnReleaseDocumentGapV1 = Readonly<{
  packageId: string;
  version: string;
  verification: 'unverified-withdrawn';
}>;

type ReleaseEntries = Readonly<{
  replacements: ReturnType<typeof partitionPreviewReleaseEntries>['replacements'];
  relations: ReturnType<typeof normalizeReleaseRelations>;
  count: number;
  installable: readonly (readonly [string, InstallableReleaseEntry])[];
  signedOrder: readonly (readonly [string, InstallableReleaseEntry | undefined])[];
}>;
const entryFacts = new WeakMap<ReleaseDocument, ReleaseEntries>();

/** The private preview order is by entry ID. Installation keeps the document's signed order. */
export function previewReleaseEntries(document: ReleaseDocument): ReleaseEntries {
  const cached = entryFacts.get(document);
  if (cached) return cached;
  let ordered: ReleaseEntries['signedOrder'] | undefined;
  let relations: ReleaseEntries['relations'] | undefined;
  const { count, installable, replacements } = partitionPreviewReleaseEntries(document.entries);
  const bundle = document.package && cardBundleRelease({ packageId: document.package.id, version: document.package.version });
  const facts = {
    count,
    // Bundled entries are already represented by native primary-book switches.
    installable: bundle ? [] : installable.sort(([a], [b]) => compareBinaryText(a, b)),
    replacements,
    get relations() { return relations ??= normalizeReleaseRelations(document); },
    get signedOrder() {
      if (bundle) return [];
      // Retain a missing definition so the planner can identify the malformed release.
      return ordered ??= workshopReleaseInventoryEntryIds(document.ordering).flatMap((entryId) => {
        const entry = localPreviewInstallableAddedEntryV1(document.entries[entryId]);
        return !document.entries[entryId] || entry ? [[entryId, entry] as const] : [];
      });
    },
  };
  entryFacts.set(document, facts);
  return facts;
}

type HydratedReleaseDocumentClosureBaseV1 = Readonly<{
  registryIndexIdentity: Readonly<{
    sha256: string;
    byteLength: number;
  }>;
  releases: readonly HydratedReleaseDocumentV1[];
  withdrawn: readonly WithdrawnReleaseDocumentGapV1[];
  usage: LocalPreviewClosureUsageV1;
}>;

export type HydratedReleaseDocumentClosureV1 =
  | (HydratedReleaseDocumentClosureBaseV1 & Readonly<{
    status: 'complete';
  }>)
  | (HydratedReleaseDocumentClosureBaseV1 & Readonly<{
    status: 'unverified-withdrawn';
  }>);

type ReleaseDocumentClosureHydrationFailureReason =
  | 'duplicate-selection'
  | 'index-verification-required'
  | 'selection-not-in-snapshot'
  | 'duplicate-document'
  | 'missing-document'
  | 'unexpected-document'
  | 'document-verification-failed';

/**
 * Deliberately contains no package identity, locator, wire bytes, or nested
 * verifier cause. Those values are public today, but keeping this boundary
 * opaque prevents a future local-content caller from accidentally widening
 * the browser privacy contract.
 */
export class ReleaseDocumentClosureHydrationError extends Error {
  readonly code = 'RELEASE_DOCUMENT_CLOSURE_INVALID' as const;

  constructor(readonly reason: ReleaseDocumentClosureHydrationFailureReason, options?: ErrorOptions) {
    super('ReleaseDocument closure hydration failed', options);
    this.name = 'ReleaseDocumentClosureHydrationError';
  }
}

type HydratableSelection = Readonly<{
  package: RegistryAvailablePackageV6;
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
}>;

function fail(reason: ReleaseDocumentClosureHydrationFailureReason): never {
  throw new ReleaseDocumentClosureHydrationError(reason);
}

const releaseIndexes = new WeakMap<
  HydratedReleaseDocumentClosureV1,
  ReadonlyMap<string, HydratedReleaseDocumentV1>
>();
const emptyIndex: ReadonlyMap<string, HydratedReleaseDocumentV1> = new Map();

/** Immutable closures follow the proposal through checkpoint restore and undo. */
export function hydratedReleaseLookup(
  closure: HydratedReleaseDocumentClosureV1 | null,
): ReadonlyMap<string, HydratedReleaseDocumentV1> {
  if (!closure) return emptyIndex;
  let index = releaseIndexes.get(closure);
  if (!index) {
    index = new Map(closure.releases.map((release) => [
      createReleaseKey(release.packageId, release.version), release,
    ]));
    releaseIndexes.set(closure, index);
  }
  return index;
}

function compareSelections(left: ExactPackageReleaseSelectionV1, right: ExactPackageReleaseSelectionV1) {
  return compareBinaryText(left.packageId, right.packageId) || compareBinaryText(left.version, right.version);
}

function resolveSelections(
  index: RegistryIndex,
  selections: readonly ExactPackageReleaseSelectionV1[],
  lane: 'actual' | 'proposal',
): Readonly<{
  hydratable: readonly HydratableSelection[];
  withdrawn: readonly WithdrawnReleaseDocumentGapV1[];
}> {
  assertRegistryPreviewClosureBudgetUsageV1({
    releases: selections.length,
    entries: 0,
    releaseDocumentBytes: 0,
  });

  const hydratable: HydratableSelection[] = [];
  const withdrawn: WithdrawnReleaseDocumentGapV1[] = [];
  const lookup = pinnedRegistryLookupV1(index);
  // Registry packages are in strict binary ID order. Visit only selected releases.
  const ordered = [...selections].sort(compareSelections);
  for (const [position, selection] of ordered.entries()) {
    const previous = ordered[position - 1];
    if (previous?.packageId === selection.packageId && (
      lane === 'proposal' || previous.version === selection.version
    )) fail('duplicate-selection');
    const pkg = lookup.registryPackage(selection.packageId);
    if (!pkg) fail('selection-not-in-snapshot');
    if (pkg.availability === 'withdrawn') {
      const release = lookup.release(pkg, selection.version);
      if (!release) fail('selection-not-in-snapshot');
      withdrawn.push(Object.freeze({
        packageId: pkg.packageId,
        version: release.version,
        verification: 'unverified-withdrawn',
      }));
      continue;
    }

    const release = lookup.release(pkg, selection.version);
    if (!release) fail('selection-not-in-snapshot');
    hydratable.push(Object.freeze({
      package: pkg,
      packageId: pkg.packageId,
      version: release.version,
      availability: release.availability,
    }));
  }

  return Object.freeze({
    hydratable: Object.freeze(hydratable),
    withdrawn: Object.freeze(withdrawn),
  });
}

function snapshotDocumentInputs(
  inputs: readonly ExactReleaseDocumentBytesV1[],
  expectedKeys: ReadonlySet<string>,
  releaseCount: number,
): ReadonlyMap<string, Uint8Array> {
  if (inputs.length > REGISTRY_PREVIEW_MAX_RELEASES) fail('unexpected-document');

  const inputsByRelease = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const input of inputs) {
    const key = createReleaseKey(input.packageId, input.version);
    if (inputsByRelease.has(key)) fail('duplicate-document');
    if (!expectedKeys.has(key)) fail('unexpected-document');
    if (!(input.bytes instanceof Uint8Array)) fail('document-verification-failed');
    if (input.bytes.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) {
      fail('document-verification-failed');
    }

    totalBytes += input.bytes.byteLength;
    assertRegistryPreviewClosureBudgetUsageV1({
      releases: releaseCount,
      entries: 0,
      releaseDocumentBytes: totalBytes,
    });
    inputsByRelease.set(key, input.bytes);
  }

  if (inputsByRelease.size !== expectedKeys.size) fail('missing-document');
  return inputsByRelease;
}

/**
 * Hydrates one exact closure without network I/O. Only captured physical evidence
 * can contain several versions of the same package after an interrupted upgrade.
 *
 * `index` must be the descriptor-bound verification handle owned by the current
 * generation-pinned browser session, not a merely decoded Registry object.
 * Every supplied byte sequence is rebound to that Index's exact ReleaseDocument
 * hash, length, schema, package identity, release facts, and artifact identity
 * before its body becomes visible to callers.
 */
export async function hydrateExactReleaseDocumentClosureV1(input: Readonly<{
  index: VerifiedPinnedRegistryIndexV1;
  selections: readonly ExactPackageReleaseSelectionV1[];
  documents: readonly ExactReleaseDocumentBytesV1[];
  lane?: 'actual' | 'proposal';
}>): Promise<HydratedReleaseDocumentClosureV1> {
  const resolved = resolveSelections(input.index.current, input.selections, input.lane ?? 'proposal');
  const expectedKeys = new Set(resolved.hydratable.map(({ packageId, version }) => (
    createReleaseKey(packageId, version)
  )));
  const documentsByRelease = snapshotDocumentInputs(
    input.documents,
    expectedKeys,
    input.selections.length,
  );

  const hydrated: HydratedReleaseDocumentV1[] = [];
  let releaseDocumentBytes = 0;
  let entries = 0;
  for (const selection of resolved.hydratable) {
    const key = createReleaseKey(selection.packageId, selection.version);
    const documentInput = documentsByRelease.get(key);
    if (!documentInput) fail('missing-document');

    let verified: Awaited<ReturnType<
      typeof verifyReleaseDocumentBytesAgainstIndexReleaseV1
    >>;
    try {
      verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
        selection.package,
        selection.version,
        documentInput,
      );
    } catch {
      fail('document-verification-failed');
    }

    const document = verified.wire;
    releaseDocumentBytes += verified.identity.byteLength;
    entries += previewReleaseEntries(document).count;
    assertRegistryPreviewClosureBudgetUsageV1({
      releases: input.selections.length,
      entries,
      releaseDocumentBytes,
    });
    const canonicalIdentity = verified.identity;
    hydrated.push(Object.freeze({
      packageId: selection.packageId,
      version: selection.version,
      availability: selection.availability,
      document,
      canonicalByteLength: canonicalIdentity.byteLength,
      get canonicalBytes() {
        return canonicalIdentity.bytes;
      },
    }));
  }

  const usage = Object.freeze({
    releases: input.selections.length,
    releaseDocumentBytes,
    entries,
  });
  const result = {
    status: resolved.withdrawn.length === 0
      ? 'complete'
      : 'unverified-withdrawn',
    releases: Object.freeze(hydrated),
    withdrawn: resolved.withdrawn,
    registryIndexIdentity: Object.freeze({
      sha256: input.index.identity.sha256,
      byteLength: input.index.identity.byteLength,
    }),
    usage,
  } as const;
  return Object.freeze(result);
}

/**
 * Builds the one plan-scoped evidence closure from already authenticated
 * release documents. The same pinned Index fixes each package/version's exact
 * document identity, so overlapping releases coalesce without reading bytes.
 * Contradictory release facts fail closed. The result is
 * immediately pruned to the current actual/target release union so proposal
 * history never becomes a second cache.
 */
export function composeHydratedReleaseDocumentEvidenceV1(input: Readonly<{
  sources: readonly HydratedReleaseDocumentClosureV1[];
  selections: readonly ExactPackageReleaseSelectionV1[];
}>): HydratedReleaseDocumentClosureV1 {
  assertRegistryPreviewClosureBudgetUsageV1({
    releases: input.selections.length,
    entries: 0,
    releaseDocumentBytes: 0,
  });
  const registryIdentity = input.sources[0]?.registryIndexIdentity;
  if (registryIdentity === undefined) {
    if (input.selections.length !== 0) fail('missing-document');
    fail('index-verification-required');
  }

  const releases = new Map<string, HydratedReleaseDocumentV1>();
  const withdrawn = new Map<string, WithdrawnReleaseDocumentGapV1>();
  for (const source of input.sources) {
    if (
      source.registryIndexIdentity.sha256 !== registryIdentity.sha256
      || source.registryIndexIdentity.byteLength !== registryIdentity.byteLength
    ) {
      fail('index-verification-required');
    }
    for (const [key, release] of hydratedReleaseLookup(source)) {
      if (withdrawn.has(key)) fail('document-verification-failed');
      const existing = releases.get(key);
      if (
        existing !== undefined
        && existing.availability !== release.availability
      ) {
        fail('document-verification-failed');
      }
      releases.set(key, release);
    }
    for (const gap of source.withdrawn) {
      const key = createReleaseKey(gap.packageId, gap.version);
      if (releases.has(key)) fail('document-verification-failed');
      if (!withdrawn.has(key)) withdrawn.set(key, gap);
    }
  }

  const stableSelections = [...input.selections].sort(compareSelections);
  const selectedReleases: HydratedReleaseDocumentV1[] = [];
  const selectedWithdrawn: WithdrawnReleaseDocumentGapV1[] = [];
  let releaseDocumentBytes = 0;
  let entries = 0;
  let previousKey: string | undefined;
  for (const selection of stableSelections) {
    const key = createReleaseKey(selection.packageId, selection.version);
    if (key === previousKey) fail('duplicate-selection');
    previousKey = key;
    const release = releases.get(key);
    const gap = withdrawn.get(key);
    if ((release === undefined) === (gap === undefined)) fail('missing-document');
    if (release !== undefined) {
      releaseDocumentBytes += release.canonicalByteLength;
      entries += previewReleaseEntries(release.document).count;
      assertRegistryPreviewClosureBudgetUsageV1({
        releases: stableSelections.length,
        entries,
        releaseDocumentBytes,
      });
      selectedReleases.push(release);
    } else {
      selectedWithdrawn.push(gap!);
    }
  }

  return Object.freeze({
    status: selectedWithdrawn.length === 0
      ? 'complete'
      : 'unverified-withdrawn',
    registryIndexIdentity: Object.freeze({ ...registryIdentity }),
    releases: Object.freeze(selectedReleases),
    withdrawn: Object.freeze(selectedWithdrawn),
    usage: Object.freeze({
      releases: stableSelections.length,
      releaseDocumentBytes,
      entries,
    }),
  });
}

/**
 * Content equivalence of two hydrated closures (either side may be null).
 * A re-hydration of the same selections produces a distinct frozen object, so
 * object identity is not a usable proxy. The pinned Index identity and exact
 * release selections already determine the authenticated document bytes.
 */
export function hydratedReleaseDocumentClosuresEquivalentV1(
  left: HydratedReleaseDocumentClosureV1 | null,
  right: HydratedReleaseDocumentClosureV1 | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (
    left.status !== right.status
    || left.registryIndexIdentity.sha256 !== right.registryIndexIdentity.sha256
    || left.registryIndexIdentity.byteLength
      !== right.registryIndexIdentity.byteLength
  ) {
    return false;
  }
  const leftUsage = left.usage;
  const rightUsage = right.usage;
  if (
    leftUsage.releases !== rightUsage.releases
    || leftUsage.releaseDocumentBytes !== rightUsage.releaseDocumentBytes
    || leftUsage.entries !== rightUsage.entries
  ) {
    return false;
  }
  if (left.withdrawn.length !== right.withdrawn.length) return false;
  for (let index = 0; index < left.withdrawn.length; index += 1) {
    const leftGap = left.withdrawn[index]!;
    const rightGap = right.withdrawn[index]!;
    if (
      leftGap.packageId !== rightGap.packageId
      || leftGap.version !== rightGap.version
      || leftGap.verification !== rightGap.verification
    ) {
      return false;
    }
  }
  if (left.releases.length !== right.releases.length) return false;
  for (let index = 0; index < left.releases.length; index += 1) {
    const leftRelease = left.releases[index]!;
    const rightRelease = right.releases[index]!;
    if (
      leftRelease.packageId !== rightRelease.packageId
      || leftRelease.version !== rightRelease.version
      || leftRelease.availability !== rightRelease.availability
    ) {
      return false;
    }
  }
  return true;
}
