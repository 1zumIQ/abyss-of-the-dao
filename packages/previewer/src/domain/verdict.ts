import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  deepFreezeLocalPreviewValue,
  localPreviewActualDiagnosticEffectsV1,
  type LocalPreviewActualDiagnosticCode,
  type LocalPreviewActualDiagnosticV1,
  type LocalPreviewActualDiagnosticEffect,
  type LocalPreviewActualPackageV1,
} from './actual-state';
import { isLocalSnapshotCoverageComplete } from './local-snapshot';
import {
  localPreviewHistoricalRelationDiagnosticCodesV1,
} from './historical-relation-diagnostics';
import {
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedPackageV1,
  type LocalPreviewResolutionDiagnosticCode,
} from './proposal';
import type { LocalPreviewReplacementAnalysis, LocalPreviewReplacementIssue } from './replacements';

export const localPreviewCheckDiagnosticCodes = [
  ...localPreviewHistoricalRelationDiagnosticCodesV1,
  'UNAVAILABLE_PACKAGE_RELEASE',
  'MODIFIED_LOCAL_CONTENT',
  'STATIC_DIRECTORY_ENABLED',
  'EXTERNAL_SCOPE_UNVERIFIED',
  'TAVERN_APPLY_SOURCE_UNVERIFIED',
  'TAVERN_APPLY_PLAN_INVALID',
  // In-place replacements, each blocking before any host mutation.
  'REPLACEMENT_TARGET_INVALID',
  'REPLACEMENT_ORIGINAL_UNAVAILABLE',
  'REPLACEMENT_PATCH_INVALID',
  'REPLACEMENT_CONFLICT',
  'REPLACEMENT_RESULT_INVALID',
  'CHARACTER_POOL_SLOT_INVALID',
  'WORLDBOOK_DIRECTORY_MISSING',
  'WORLDBOOK_DIRECTORY_INVALID',
  // What the captured card lacks without blocking the plan.
  'DIRECTORY_FILTERING_UNAVAILABLE',
  'INJECTION_ENTRIES_RESET',
  'CHARACTER_POOL_UPDATE_UNAVAILABLE',
  'CARD_ORIGINALS_UNAVAILABLE',
] as const;

export type LocalPreviewCheckDiagnosticCode =
  typeof localPreviewCheckDiagnosticCodes[number];

export type LocalPreviewVerdictDiagnosticCode =
  | LocalPreviewActualDiagnosticCode
  | LocalPreviewResolutionDiagnosticCode
  | LocalPreviewCheckDiagnosticCode;

const localPreviewHistoricalRelationDiagnosticCodeSet: ReadonlySet<
  LocalPreviewVerdictDiagnosticCode
> = new Set(localPreviewHistoricalRelationDiagnosticCodesV1);

type LocalPreviewVerdictDiagnosticV1 = Readonly<{
  code: LocalPreviewVerdictDiagnosticCode;
  effect: 'warning' | 'blocking';
}>;

export const localPreviewNoVerdictReasons = [
  'checking',
  'pending-card-context',
  'unsupported-card',
  'package-release-not-in-snapshot',
  'snapshot-expired',
  'cancelled',
  'network-incomplete',
  'client-profile-limit-exceeded',
  'resolution-incomplete',
  'closure-incomplete',
] as const;

export type LocalPreviewNoVerdictReason =
  typeof localPreviewNoVerdictReasons[number];

/** Why a session has no verdict beyond what one check can say. */
export const localPreviewSessionReasons = [
  'initializing',
  'check-incomplete',
  'ended-reload-required',
] as const;

/** What a session says of its check: a settled verdict, or why there is none now. */
export type LocalPreviewAnalysis =
  | Readonly<{ status: 'verdict'; reason: null }>
  | Readonly<{
    status: 'checking' | 'no-verdict';
    reason: LocalPreviewNoVerdictReason | typeof localPreviewSessionReasons[number];
  }>;

export const localPreviewVerdicts = ['valid', 'valid-with-warnings', 'invalid'] as const;
type LocalPreviewVerdictV1 = typeof localPreviewVerdicts[number];

export type LocalPreviewVerdictResultV1 = ReturnType<typeof evaluateLocalPreviewVerdictV1>;

/** Warnings describe reviewable findings and never block applying a plan. */
export function isLocalPreviewVerdictApplicableV1(
  result: Pick<LocalPreviewVerdictResultV1, 'status' | 'verdict'>
    | Readonly<{ status: 'checking'; verdict: null }>,
): boolean {
  return result.status === 'verdict' && result.verdict !== 'invalid';
}

/**
 * Repair is useful before the resolver has evaluated a writable exact card,
 * or when the last resolver attempt could not finish. A completed
 * unsatisfiable result is intentionally excluded: repeating the same action
 * cannot produce a different assignment without another direct edit.
 */
export function isLocalPreviewRepairAvailableV1(input: Readonly<{
  state: LocalPreviewProposalStateV1;
  verdict: LocalPreviewVerdictResultV1;
  readOnly: boolean;
}>): boolean {
  if (
    input.readOnly
    || input.state.actual?.cardContext !== 'exact'
  ) {
    return false;
  }
  if (input.verdict.status === 'no-verdict') {
    return input.verdict.reason === 'resolution-incomplete'
      || input.verdict.reason === 'closure-incomplete';
  }
  return input.verdict.verdict === 'invalid'
    && input.state.resolution.status === 'unchecked'
    && input.verdict.diagnosticCodes.some((code) => (
      code === 'UNAVAILABLE_PACKAGE_RELEASE' || localPreviewHistoricalRelationDiagnosticCodeSet.has(code)
    ));
}

type LocalPreviewVerdictPhaseV1 =
  | 'checking'
  | 'complete'
  | 'snapshot-expired'
  | 'cancelled'
  | 'network-incomplete'
  | 'client-profile-limit-exceeded'
  | 'resolution-incomplete';

const checkDiagnosticEffects = {
  DEPENDENCY_MISSING: 'blocking',
  DEPENDENCY_RANGE_UNSATISFIED: 'blocking',
  DECLARED_CONFLICT: 'blocking',
  RELEASE_INELIGIBLE: 'blocking',
  DEPENDENCY_CYCLE: 'blocking',
  UNAVAILABLE_PACKAGE_RELEASE: 'blocking',
  MODIFIED_LOCAL_CONTENT: 'warning',
  STATIC_DIRECTORY_ENABLED: 'warning',
  EXTERNAL_SCOPE_UNVERIFIED: 'warning',
  TAVERN_APPLY_SOURCE_UNVERIFIED: 'blocking',
  TAVERN_APPLY_PLAN_INVALID: 'blocking',
  REPLACEMENT_TARGET_INVALID: 'blocking',
  REPLACEMENT_ORIGINAL_UNAVAILABLE: 'blocking',
  REPLACEMENT_PATCH_INVALID: 'blocking',
  REPLACEMENT_CONFLICT: 'blocking',
  REPLACEMENT_RESULT_INVALID: 'blocking',
  CHARACTER_POOL_SLOT_INVALID: 'blocking',
  WORLDBOOK_DIRECTORY_MISSING: 'blocking',
  WORLDBOOK_DIRECTORY_INVALID: 'blocking',
  DIRECTORY_FILTERING_UNAVAILABLE: 'warning',
  INJECTION_ENTRIES_RESET: 'warning',
  CHARACTER_POOL_UPDATE_UNAVAILABLE: 'warning',
  CARD_ORIGINALS_UNAVAILABLE: 'warning',
} as const satisfies Readonly<Record<
  LocalPreviewCheckDiagnosticCode,
  LocalPreviewVerdictDiagnosticV1['effect']
>>;

const resolutionDiagnosticEffects = {
  DEPENDENCY_UNSATISFIABLE: 'blocking',
  DEPENDENCY_CONFLICT: 'blocking',
  DEPENDENCY_CYCLE: 'blocking',
  HARD_EXCLUSION_REQUIRED: 'blocking',
  HARD_PIN_UNAVAILABLE: 'blocking',
  RELEASE_INELIGIBLE: 'blocking',
  RESOLUTION_RESULT_INVALID: 'blocking',
} as const satisfies Readonly<Record<
  LocalPreviewResolutionDiagnosticCode,
  LocalPreviewVerdictDiagnosticV1['effect']
>>;

export const replacementDiagnosticCode = {
  target: 'REPLACEMENT_TARGET_INVALID',
  version: 'CHARACTER_POOL_SLOT_INVALID',
  missing: 'CHARACTER_POOL_SLOT_INVALID',
  template: 'CHARACTER_POOL_SLOT_INVALID',
  'directory-binding': 'WORLDBOOK_DIRECTORY_MISSING',
  directory: 'WORLDBOOK_DIRECTORY_INVALID',
  'original-unavailable': 'REPLACEMENT_ORIGINAL_UNAVAILABLE',
  'invalid-patch': 'REPLACEMENT_PATCH_INVALID',
  conflict: 'REPLACEMENT_CONFLICT',
  'invalid-result': 'REPLACEMENT_RESULT_INVALID',
} as const satisfies Readonly<Record<
  Exclude<LocalPreviewReplacementAnalysis['targets'][number]['status'], 'merged'>
    | 'target'
    | Exclude<LocalPreviewReplacementIssue, { kind: 'target' }>['reason'],
  LocalPreviewCheckDiagnosticCode
>>;

export function replacementIssueCode(issue: LocalPreviewReplacementIssue) {
  return replacementDiagnosticCode[issue.kind === 'target' ? issue.kind : issue.reason];
}

/**
 * The blocking findings of a proposed configuration's in-place replacements.
 * An invalid patch, a conflict between valid patches and an invalid merged
 * result stay distinct; each names its target in the analysis.
 */
export function localPreviewReplacementCheckDiagnosticsV1(
  analysis: LocalPreviewReplacementAnalysis | null,
): readonly Readonly<{ code: LocalPreviewCheckDiagnosticCode }>[] {
  if (analysis === null) return Object.freeze([]);
  const codes = new Set<LocalPreviewCheckDiagnosticCode>();
  for (const target of analysis.targets) {
    if (target.status !== 'merged') codes.add(replacementDiagnosticCode[target.status]);
  }
  for (const issue of analysis.issues) {
    codes.add(replacementIssueCode(issue));
  }
  return Object.freeze([...codes].sort(compareUtf16CodeUnits).map((code) => Object.freeze({ code })));
}

type LocalPreviewVerdictDiagnosticEffectV1 =
  LocalPreviewActualDiagnosticEffect;

/** One semantic effect authority shared by verdict and presentation layers. */
export function localPreviewVerdictDiagnosticEffectV1(
  code: LocalPreviewVerdictDiagnosticCode,
): LocalPreviewVerdictDiagnosticEffectV1 {
  if (code in checkDiagnosticEffects) {
    return checkDiagnosticEffects[code as LocalPreviewCheckDiagnosticCode];
  }
  if (code in resolutionDiagnosticEffects) {
    return resolutionDiagnosticEffects[code as LocalPreviewResolutionDiagnosticCode];
  }
  return localPreviewActualDiagnosticEffectsV1[
    code as LocalPreviewActualDiagnosticCode
  ];
}

function stableCodes(
  codes: Iterable<LocalPreviewVerdictDiagnosticCode>,
): readonly LocalPreviewVerdictDiagnosticCode[] {
  return Object.freeze([...new Set(codes)].sort(compareUtf16CodeUnits));
}

function noVerdict(
  reason: LocalPreviewNoVerdictReason,
  codes: Iterable<LocalPreviewVerdictDiagnosticCode>,
) {
  return deepFreezeLocalPreviewValue({
    status: 'no-verdict',
    verdict: null,
    reason,
    diagnosticCodes: stableCodes(codes),
  } as const);
}

function normalizeExtraDiagnostic(
  input: Readonly<{
    code: LocalPreviewCheckDiagnosticCode;
    effect?: LocalPreviewVerdictDiagnosticV1['effect'];
  }>,
): LocalPreviewVerdictDiagnosticV1 {
  const expected = checkDiagnosticEffects[input.code];
  if (input.effect !== undefined && input.effect !== expected) {
    throw new TypeError('Local preview verdict diagnostic effect invariant failed');
  }
  return Object.freeze({ code: input.code, effect: expected });
}

function actualDiagnosticForVerdict(
  diagnostic: Readonly<{
    code: LocalPreviewActualDiagnosticCode;
    effect: LocalPreviewActualDiagnosticEffect;
  }>,
): LocalPreviewVerdictDiagnosticV1 | null {
  return diagnostic.effect === 'no-verdict'
    ? null
    : Object.freeze({ code: diagnostic.code, effect: diagnostic.effect });
}

export function proposedPackageSupersedesActualDiagnostics(
  actualPackage: LocalPreviewActualPackageV1,
  proposedPackage: LocalPreviewProposedPackageV1 | undefined,
): boolean {
  if (!proposedPackage) return true;

  const selectedRelease = actualPackage.selectedRelease;
  if (selectedRelease === null) {
    return proposedPackage.version !== null
      || proposedPackage.artifactSha256 !== null
      || proposedPackage.availability !== 'unresolved';
  }
  if (
    proposedPackage.version !== selectedRelease.version
    || proposedPackage.artifactSha256 !== selectedRelease.artifactSha256
    || proposedPackage.availability !== selectedRelease.availability
  ) {
    return true;
  }

  const actualEntries = workshopEntriesById(actualPackage.entries);
  if (actualEntries.size !== proposedPackage.entries.length) return true;
  return proposedPackage.entries.some((entry) => {
    const actualEntry = actualEntries.get(entry.entryId);
    return !actualEntry
      || actualEntry.kind !== entry.kind
      || (
        entry.source === 'release-default'
        && (
          actualEntry.enabled === null
          || actualEntry.bindingStatus === 'unverified'
          || actualEntry.bindingStatus === 'unverified-withdrawn'
        )
      );
  });
}

/**
 * Package findings describe the imported baseline. They stop affecting the
 * proposed verdict once that exact target has been removed, replaced, or
 * rebuilt from authenticated release defaults. Core and global facts remain.
 */
function scopedActualDiagnostics(
  state: LocalPreviewProposalStateV1,
): readonly LocalPreviewActualDiagnosticV1[] {
  if (!state.actual) return Object.freeze([]);
  const coreDiagnostics = state.actual.core?.diagnostics ?? [];
  const allPackageDiagnostics = state.actual.packages.flatMap(
    ({ diagnostics }) => diagnostics,
  );
  const nodeDiagnosticCodes = new Set([
    ...coreDiagnostics,
    ...allPackageDiagnostics,
  ].map(({ code }) => code));
  const globalDiagnostics = state.actual.diagnostics.filter(({ code }) => (
    !nodeDiagnosticCodes.has(code)
  ));
  const proposedPackages = new Map(state.packages.map((pkg) => [pkg.id, pkg] as const));
  const componentDiagnostics = coreDiagnostics;
  const packageDiagnostics = state.actual.packages.flatMap((pkg) => (
    proposedPackageSupersedesActualDiagnostics(pkg, proposedPackages.get(pkg.id))
      ? []
      : pkg.diagnostics
  ));
  return Object.freeze([
    ...globalDiagnostics,
    ...componentDiagnostics,
    ...packageDiagnostics,
  ]);
}

/**
 * Produces a final verdict only after the caller confirms the exact closure and
 * all content checks completed. Every incomplete operational state remains a
 * distinct no-verdict result instead of being reported as invalid.
 */
export function evaluateLocalPreviewVerdictV1(input: Readonly<{
  state: LocalPreviewProposalStateV1;
  phase: LocalPreviewVerdictPhaseV1;
  closureComplete: boolean;
  diagnostics?: readonly Readonly<{
    code: LocalPreviewCheckDiagnosticCode;
    effect?: LocalPreviewVerdictDiagnosticV1['effect'];
  }>[];
}>) {
  const actualDiagnostics = scopedActualDiagnostics(input.state);
  const actualCodes = actualDiagnostics.map(({ code }) => code);
  const resolutionCodes = input.state.resolution.diagnosticCodes;
  const extraDiagnostics = (input.diagnostics ?? []).map(normalizeExtraDiagnostic);
  const allCodes: LocalPreviewVerdictDiagnosticCode[] = [
    ...actualCodes,
    ...resolutionCodes,
    ...extraDiagnostics.map(({ code }) => code),
  ];

  if (input.phase !== 'complete') {
    return noVerdict(input.phase, allCodes);
  }
  if (input.state.actual === null) {
    return noVerdict('pending-card-context', allCodes);
  }
  if (input.state.actual.cardContext === 'unsupported-card') {
    return noVerdict('unsupported-card', allCodes);
  }
  if (actualCodes.includes('PACKAGE_RELEASE_NOT_IN_SNAPSHOT')) {
    return noVerdict('package-release-not-in-snapshot', allCodes);
  }
  if (input.state.resolution.status === 'incomplete') {
    const reason = input.state.resolution.incompleteReason;
    return noVerdict(
      reason === 'cancelled'
        ? 'cancelled'
        : reason === 'network-incomplete'
          ? 'network-incomplete'
          : reason === 'client-profile-limit-exceeded'
            ? 'client-profile-limit-exceeded'
            : 'resolution-incomplete',
      allCodes,
    );
  }
  if (!input.closureComplete) {
    return noVerdict('closure-incomplete', allCodes);
  }

  const diagnostics: LocalPreviewVerdictDiagnosticV1[] = [
    ...(actualDiagnostics
      .map(actualDiagnosticForVerdict)
      .filter((value): value is LocalPreviewVerdictDiagnosticV1 => value !== null)),
    ...resolutionCodes.map((code): LocalPreviewVerdictDiagnosticV1 => Object.freeze({
      code,
      effect: resolutionDiagnosticEffects[code],
    })),
    ...extraDiagnostics,
  ];
  if (input.state.packages.some(({ availability, version }) => (
    version !== null && (availability === 'withdrawn' || availability === 'yanked')
  ))) {
    diagnostics.push(Object.freeze({
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      effect: 'blocking',
    }));
  }
  const codes = stableCodes(diagnostics.map(({ code }) => code));
  const verdict: LocalPreviewVerdictV1 = diagnostics.some(
    ({ effect }) => effect === 'blocking',
  )
    ? 'invalid'
    : diagnostics.some(({ effect }) => effect === 'warning')
      || !isLocalSnapshotCoverageComplete(input.state.actual.coverage)
      ? 'valid-with-warnings'
      : 'valid';
  return deepFreezeLocalPreviewValue({
    status: 'verdict',
    verdict,
    reason: null,
    diagnosticCodes: codes,
  } as const);
}
