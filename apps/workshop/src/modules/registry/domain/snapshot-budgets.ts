import {
  REGISTRY_BUDGET_WARNING_RATIO,
  REGISTRY_INDEX_MAX_BROTLI_BYTES,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELATION_EDGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from './snapshot-common';
import { encodeRegistryCanonicalJson } from './snapshot-codec';
import {
  decodeRegistryIndexWire,
  registryIndexWireSchemaV3,
} from './snapshot-index';
import {
  decodeReleaseDocumentWire,
  releaseDocumentWireSchemaV1,
  releaseDocumentWireSchemaV2,
} from './release-document';

export const REGISTRY_PROTOCOL_BUDGETS_V1 = Object.freeze({
  snapshotDescriptorCanonicalBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  indexCanonicalBytes: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  indexBrotliBytes: REGISTRY_INDEX_MAX_BROTLI_BYTES,
  packages: REGISTRY_INDEX_MAX_PACKAGES,
  releases: REGISTRY_INDEX_MAX_RELEASES,
  releasesPerPackage: REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  relationEdges: REGISTRY_INDEX_MAX_RELATION_EDGES,
  cardManifests: REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  releaseDocumentCanonicalBytes: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  previewReleases: REGISTRY_PREVIEW_MAX_RELEASES,
  previewReleaseDocumentBytes: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  previewEntries: REGISTRY_PREVIEW_MAX_ENTRIES,
  warningRatio: REGISTRY_BUDGET_WARNING_RATIO,
} as const);

export type RegistryProtocolBudgetName = Exclude<
  keyof typeof REGISTRY_PROTOCOL_BUDGETS_V1,
  'warningRatio'
>;

export type RegistryIndexBudgetNameV1 = Extract<
  RegistryProtocolBudgetName,
  | 'indexCanonicalBytes'
  | 'indexBrotliBytes'
  | 'packages'
  | 'releases'
  | 'releasesPerPackage'
  | 'relationEdges'
  | 'cardManifests'
>;

const REGISTRY_INDEX_BUDGET_NAMES_V1 = Object.freeze([
  'indexCanonicalBytes',
  'indexBrotliBytes',
  'packages',
  'releases',
  'releasesPerPackage',
  'relationEdges',
  'cardManifests',
] as const satisfies readonly RegistryIndexBudgetNameV1[]);

export class RegistryProtocolBudgetExceededError extends RangeError {
  readonly code = 'REGISTRY_PROTOCOL_BUDGET_EXCEEDED' as const;

  constructor(
    readonly budget: RegistryProtocolBudgetName,
    readonly actual: number,
    readonly limit: number,
  ) {
    super(`Registry ${budget} budget exceeded: ${actual} > ${limit}`);
    this.name = 'RegistryProtocolBudgetExceededError';
  }
}

export class RegistryClientProfileLimitExceededError extends RangeError {
  readonly code = 'CLIENT_PROFILE_LIMIT_EXCEEDED' as const;

  constructor(
    readonly budget: Extract<
      RegistryProtocolBudgetName,
      'previewReleases' | 'previewReleaseDocumentBytes' | 'previewEntries'
    >,
    readonly actual: number,
    readonly limit: number,
  ) {
    super(`Registry client ${budget} limit exceeded: ${actual} > ${limit}`);
    this.name = 'RegistryClientProfileLimitExceededError';
  }
}

export type RegistryIndexBudgetUsageV1 = Readonly<{
  indexCanonicalBytes: number;
  indexBrotliBytes: number;
  packages: number;
  releases: number;
  releasesPerPackage: number;
  relationEdges: number;
  cardManifests: number;
  warningBudgets: readonly RegistryIndexBudgetNameV1[];
}>;

export type RegistryIndexBudgetCountersV1 = Omit<
  RegistryIndexBudgetUsageV1,
  'warningBudgets'
>;

function assertBudget(
  budget: RegistryProtocolBudgetName,
  actual: number,
): void {
  const limit = REGISTRY_PROTOCOL_BUDGETS_V1[budget];
  if (actual > limit) {
    throw new RegistryProtocolBudgetExceededError(budget, actual, limit);
  }
}

function assertNonNegativeSafeBudgetCounter(
  budget: RegistryProtocolBudgetName,
  actual: number,
): void {
  if (!Number.isSafeInteger(actual) || actual < 0) {
    throw new TypeError(`Registry ${budget} usage must be a non-negative safe integer`);
  }
}

/**
 * Applies every Index hard cap and warning threshold to already measured
 * counters. Keeping this pure makes publisher and browser accounting share one
 * boundary and lets every fixed dimension be tested without enormous fixtures.
 */
export function assessRegistryIndexBudgetUsageV1(
  counters: RegistryIndexBudgetCountersV1,
): RegistryIndexBudgetUsageV1 {
  for (const budget of REGISTRY_INDEX_BUDGET_NAMES_V1) {
    const actual = counters[budget];
    assertNonNegativeSafeBudgetCounter(budget, actual);
    assertBudget(budget, actual);
  }
  const warningBudgets = REGISTRY_INDEX_BUDGET_NAMES_V1.filter((budget) => (
    counters[budget] >= REGISTRY_PROTOCOL_BUDGETS_V1[budget]
      * REGISTRY_BUDGET_WARNING_RATIO
  ));
  return Object.freeze({
    ...counters,
    warningBudgets: Object.freeze(warningBudgets),
  });
}

export function inspectRegistryIndexBudgetsV1(
  indexInput: unknown,
  brotliByteLength: number,
): RegistryIndexBudgetUsageV1 {
  if (!Number.isSafeInteger(brotliByteLength) || brotliByteLength < 0) {
    throw new TypeError('Registry Index Brotli length must be a non-negative safe integer');
  }
  const index = decodeRegistryIndexWire(indexInput);
  const indexCanonicalBytes = encodeRegistryCanonicalJson(
    registryIndexWireSchemaV3,
    index,
  ).byteLength;
  const packages = index.packages.length;
  const releases = index.packages.reduce(
    (count, pkg) => count + pkg.releases.length,
    0,
  );
  const releasesPerPackage = index.packages.reduce(
    (maximum, pkg) => Math.max(maximum, pkg.releases.length),
    0,
  );
  const relationEdges = index.packages.reduce(
    (count, pkg) => count + pkg.releases.reduce(
      (releaseCount, release) => releaseCount
        + Object.keys(release.dependencies).length
        + Object.keys(release.conflicts).length,
      0,
    ),
    0,
  );
  const cardManifests = index.cardManifests.length;

  return assessRegistryIndexBudgetUsageV1({
    indexCanonicalBytes,
    indexBrotliBytes: brotliByteLength,
    packages,
    releases,
    releasesPerPackage,
    relationEdges,
    cardManifests,
  });
}

export type RegistryPreviewClosureBudgetUsageV1 = Readonly<{
  releases: number;
  releaseDocumentBytes: number;
  entries: number;
}>;

/** Applies the complete client closure profile to already measured usage. */
export function assertRegistryPreviewClosureBudgetUsageV1(
  usage: RegistryPreviewClosureBudgetUsageV1,
): RegistryPreviewClosureBudgetUsageV1 {
  assertNonNegativeSafeBudgetCounter('previewReleases', usage.releases);
  assertNonNegativeSafeBudgetCounter(
    'previewReleaseDocumentBytes',
    usage.releaseDocumentBytes,
  );
  assertNonNegativeSafeBudgetCounter('previewEntries', usage.entries);
  assertClientProfileBudget('previewReleases', usage.releases);
  assertClientProfileBudget(
    'previewReleaseDocumentBytes',
    usage.releaseDocumentBytes,
  );
  assertClientProfileBudget('previewEntries', usage.entries);
  return Object.freeze({ ...usage });
}

export function inspectRegistryPreviewClosureBudgetsV1(
  releaseDocumentInputs: readonly unknown[],
): RegistryPreviewClosureBudgetUsageV1 {
  const releases = releaseDocumentInputs.length;
  let releaseDocumentBytes = 0;
  let entries = 0;
  for (const input of releaseDocumentInputs) {
    const document = decodeReleaseDocumentWire(input);
    const byteLength = document.schemaVersion === 1
      ? encodeRegistryCanonicalJson(
          releaseDocumentWireSchemaV1,
          document,
        ).byteLength
      : encodeRegistryCanonicalJson(
          releaseDocumentWireSchemaV2,
          document,
        ).byteLength;
    assertBudget('releaseDocumentCanonicalBytes', byteLength);
    releaseDocumentBytes += byteLength;
    entries += Object.keys(document.entries).length;
  }

  return assertRegistryPreviewClosureBudgetUsageV1({
    releases,
    releaseDocumentBytes,
    entries,
  });
}

function assertClientProfileBudget(
  budget: 'previewReleases' | 'previewReleaseDocumentBytes' | 'previewEntries',
  actual: number,
): void {
  const limit = REGISTRY_PROTOCOL_BUDGETS_V1[budget];
  if (actual > limit) {
    throw new RegistryClientProfileLimitExceededError(budget, actual, limit);
  }
}
