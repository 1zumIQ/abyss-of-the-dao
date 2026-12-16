import { DAOYUAN_CORE_ID, type CardSourceType } from '@daoyuan/domain/card-manifest';
import type { LocalPreviewDiagnosticSubjectV1 } from '@daoyuan/previewer/domain/actual-state';
import { matchesCardEntrySourceName } from '@daoyuan/previewer/domain/card-entry-name';
import {
  workshopTavernApplyPlanErrorCodeV1,
  type LocalPreviewTavernApplyRejectionV1,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
  type WorkshopTavernApplyPlanFailureReasonV1,
  type workshopTavernApplyEvidenceEntryKindsV1,
  type workshopTavernApplyUnavailableInputsV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import type { LocalPreviewReplacementAnalysis } from '@daoyuan/previewer/domain/replacements';
import type { LocalPreviewVerdictDiagnosticCode } from '@daoyuan/previewer/domain/verdict';

import {
  localPreviewDiagnosticDetailValueMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';

type OwnershipSubject = Extract<LocalPreviewDiagnosticSubjectV1, { kind: 'ownership' }>;
type LocalPreviewOwnershipReasonV1 = OwnershipSubject['candidates'][number]['reasons'][number];

const ownershipReasons: Readonly<Record<LocalPreviewOwnershipReasonV1, null>> = {
  unbound: null,
  'binding-count': null,
  'ledger-count': null,
  'invalid-binding': null,
  'invalid-ledger': null,
  'character-mismatch': null,
  'installation-mismatch': null,
  'name-mismatch': null,
  'multiple-candidates': null,
};
export const localPreviewOwnershipReasonsV1 = Object.freeze(
  Object.keys(ownershipReasons),
) as readonly [LocalPreviewOwnershipReasonV1, ...LocalPreviewOwnershipReasonV1[]];

/**
 * Why one in-place replacement blocks the plan: a target issue, a merge
 * status other than merged, or a character-pool slot the runtime would not
 * recognize.
 */
export const localPreviewReplacementDetailReasonsV1 = [
  'owner-dependency-missing',
  'target-missing',
  'target-kind-mismatch',
  'target-is-replacement',
  'original-unavailable',
  'invalid-patch',
  'conflict',
  'invalid-result',
  'character-pool-slot',
] as const;

type LocalPreviewReplacementDetailReasonV1 = typeof localPreviewReplacementDetailReasonsV1[number];

type LocalPreviewDetailContributorV1 = Readonly<{ packageId: string; version: string; entryId: string }>;

/**
 * One locale-free evidence line. Values are bounded host text: null means the
 * host value was unreadable, and the UI supplies every surrounding word.
 */
export type LocalPreviewDiagnosticDetailV1 =
  | Readonly<{
    kind: 'ownership';
    worldbookName: string;
    nameTruncated: boolean;
    bound: boolean;
    bindingCount: number;
    validBindingCount: number;
    ledgerCount: number;
    validLedgerCount: number;
    reasons: readonly LocalPreviewOwnershipReasonV1[];
  }>
  | Readonly<{
    kind: 'third-party-entry';
    name: string | null;
    uid: number | null;
  }>
  | Readonly<{
    kind: 'locator';
    sourceType: CardSourceType;
    name: string | null;
    position: number;
    id: string | null;
  }>
  | Readonly<{
    kind: 'locator-expected';
    sourceType: CardSourceType;
    name: string;
    id: string;
    candidateCount: number;
  }>
  | Readonly<{
    kind: 'locator-candidate';
    expectedName: string;
    position: number;
    name: string | null;
    id: string | null;
    idMatches: boolean;
    nameMatches: boolean;
  }>
  | Readonly<{ kind: 'extension'; id: string; version: string | null; versionRange: string }>
  | Readonly<{
    kind: 'regex-conflict';
    characterName: string | null;
    scope: 'global' | 'preset';
    externalName: string | null;
    id: string;
  }>
  | Readonly<{ kind: 'runtime'; version: string; versionRange: string }>
  /** A historical release conflicts with card components, so it can never be installed. */
  | Readonly<{
    kind: 'release-ineligible';
    packageId: string;
    version: string;
    componentIds: readonly string[];
    omittedComponentCount: number;
  }>
  /**
   * One in-place replacement that blocks the plan: its target entry and exact
   * owner version, the JSON Pointer at issue when there is one, and the
   * declarations that contribute to it.
   */
  | Readonly<{
    kind: 'replacement';
    reason: LocalPreviewReplacementDetailReasonV1;
    packageId: string;
    entryId: string;
    ownerVersion: string | null;
    pointer: string | null;
    contributors: readonly LocalPreviewDetailContributorV1[];
    omittedContributorCount: number;
  }>
  | Readonly<{
    kind: 'tavern-apply-rejection';
    reason: WorkshopTavernApplyPlanFailureReasonV1;
    /** The stable error code users copy when reporting the rejection. */
    code: string;
    packageId: string | null;
    entryId: string | null;
  }>
  | Readonly<{ kind: 'tavern-apply-evidence'; fact: LocalPreviewTavernApplyEvidenceFactV1 }>;

type EntryKind = (typeof workshopTavernApplyEvidenceEntryKindsV1)[number];

/**
 * One bounded comparison fact behind a rejected Tavern apply check, shown in
 * the preflight overlay beside the reason. IDs are public package entry IDs or
 * opaque host IDs; at most four per fact, the rest counted.
 */
type LocalPreviewTavernApplyEvidenceFactV1 =
  | Readonly<{ type: 'ledger-regex'; recordedId: string | null; signedId: string | null }>
  | Readonly<{ type: 'observed-regex'; ids: readonly (string | null)[]; omittedCount: number }>
  | Readonly<{ type: 'entry-count'; expected: number; observed: number }>
  | Readonly<{
    type: 'entries';
    difference: 'missing' | 'unexpected' | 'duplicated';
    ids: readonly string[];
    omittedCount: number;
  }>
  | Readonly<{
    type: 'kind';
    entries: readonly Readonly<{ entryId: string; expectedKind: EntryKind; observedKind: EntryKind }>[];
    omittedCount: number;
  }>
  | Readonly<{ type: 'order' }>
  | Readonly<{ type: 'unavailable'; inputs: readonly (typeof workshopTavernApplyUnavailableInputsV1)[number][] }>;

/** At most this many IDs per overlay fact; the copied report lists more. */
export const LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS = 4;

function boundedFact<Value>(values: readonly Value[], omitted: number): Readonly<{
  items: Value[];
  omittedCount: number;
}> {
  return {
    items: values.slice(0, LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
    omittedCount: omitted + Math.max(0, values.length - LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
  };
}

function bounded(value: string | number): string;
function bounded(value: string | number | null): string | null;
function bounded(value: string | number | null): string | null {
  if (value === null) return null;
  const text = String(value);
  return text.length > localPreviewDiagnosticDetailValueMaxLengthV1
    ? `${text.slice(0, localPreviewDiagnosticDetailValueMaxLengthV1 - 1)}…`
    : text;
}

/** Only locator and environment facts enter this bounded, local UI summary. */
export function presentLocalPreviewDiagnosticSubjects(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): Readonly<{ details: readonly LocalPreviewDiagnosticDetailV1[]; omittedDetailCount: number }> {
  const details: LocalPreviewDiagnosticDetailV1[] = [];
  let omittedDetailCount = 0;
  const add = (detail: LocalPreviewDiagnosticDetailV1) => {
    if (details.length === localPreviewViewModelProfileV1.diagnosticDetails) {
      omittedDetailCount += 1;
      return;
    }
    details.push(Object.freeze(detail));
  };
  for (const subject of subjects) {
    switch (subject.kind) {
      case 'ownership':
        omittedDetailCount += subject.omittedCandidateCount;
        for (const candidate of subject.candidates) {
          // The owner already scoped these reasons to the actual identity rules.
          // A bound book's readable name need not match the generated name.
          add({
            kind: 'ownership',
            worldbookName: bounded(candidate.worldbookName),
            nameTruncated: candidate.nameTruncated,
            bound: candidate.bound,
            bindingCount: candidate.bindingCount,
            validBindingCount: candidate.validBindingCount,
            ledgerCount: candidate.ledgerCount,
            validLedgerCount: candidate.validLedgerCount,
            reasons: Object.freeze([...candidate.reasons]),
          });
        }
        break;
      case 'third-party-entries':
        omittedDetailCount += subject.omittedCount;
        for (const { name, uid } of subject.entries) {
          add({ kind: 'third-party-entry', name: name === null ? null : bounded(name), uid });
        }
        break;
      case 'entry-locator': {
        const { sourceType, expected } = subject;
        const onlyCandidate = subject.candidates.length === 1 ? subject.candidates[0] : undefined;
        if (onlyCandidate?.sourceId === expected.sourceId
          && matchesCardEntrySourceName(sourceType, onlyCandidate.sourceName, expected.sourceName)) {
          add({
            kind: 'locator',
            sourceType,
            name: bounded(onlyCandidate.sourceName),
            position: onlyCandidate.sourceIndex + 1,
            id: bounded(onlyCandidate.sourceId),
          });
          break;
        }
        add({
          kind: 'locator-expected',
          sourceType,
          name: bounded(expected.sourceName),
          id: bounded(expected.sourceId),
          candidateCount: subject.candidates.length,
        });
        for (const candidate of subject.candidates) {
          add({
            kind: 'locator-candidate',
            expectedName: bounded(expected.sourceName),
            position: candidate.sourceIndex + 1,
            name: bounded(candidate.sourceName),
            id: bounded(candidate.sourceId),
            idMatches: candidate.sourceId === expected.sourceId,
            nameMatches: matchesCardEntrySourceName(sourceType, candidate.sourceName, expected.sourceName),
          });
        }
        break;
      }
      case 'extension':
        add({
          kind: 'extension',
          id: bounded(subject.id),
          version: bounded(subject.version),
          versionRange: bounded(subject.versionRange),
        });
        break;
      case 'regex-conflict':
        for (const name of subject.characterNames) {
          add({
            kind: 'regex-conflict',
            characterName: name === null ? null : bounded(name),
            scope: subject.scope,
            externalName: subject.externalName === null ? null : bounded(subject.externalName),
            id: bounded(subject.id),
          });
        }
        break;
      case 'runtime':
        add({
          kind: 'runtime',
          version: bounded(subject.version),
          versionRange: bounded(subject.versionRange),
        });
        break;
      case 'release-ineligible':
        add(releaseIneligibleDetail(subject.packageId, subject.version, subject.componentIds));
        break;
    }
  }
  return { details, omittedDetailCount };
}

function releaseIneligibleDetail(
  packageId: string,
  version: string,
  componentIds: readonly string[],
): LocalPreviewDiagnosticDetailV1 {
  const components = boundedFact(componentIds.map((id) => bounded(id)), 0);
  return {
    kind: 'release-ineligible',
    packageId: bounded(packageId),
    version: bounded(version),
    componentIds: Object.freeze(components.items),
    omittedComponentCount: components.omittedCount,
  };
}

/**
 * The ineligible historical releases a check names, each once, as bounded
 * details: the release and the card components it conflicts with.
 */
export function presentLocalPreviewIneligibleReleases(
  releases: readonly Readonly<{ packageId: string; version: string; componentIds: readonly string[] }>[],
): Readonly<{ details: readonly LocalPreviewDiagnosticDetailV1[]; omittedDetailCount: number }> {
  const byRelease = new Map<string, Readonly<{ packageId: string; version: string; componentIds: Set<string> }>>();
  for (const { packageId, version, componentIds } of releases) {
    const key = `${packageId}\u0000${version}`;
    const release = byRelease.get(key) ?? { packageId, version, componentIds: new Set<string>() };
    for (const componentId of componentIds) release.componentIds.add(componentId);
    byRelease.set(key, release);
  }
  const all = [...byRelease.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([, release]) => releaseIneligibleDetail(release.packageId, release.version, [...release.componentIds].sort()));
  const limit = localPreviewViewModelProfileV1.diagnosticDetails;
  return {
    details: Object.freeze(all.slice(0, limit).map((detail) => Object.freeze(detail))),
    omittedDetailCount: Math.max(0, all.length - limit),
  };
}

function replacementDetail(
  reason: LocalPreviewReplacementDetailReasonV1,
  target: Readonly<{ packageId: string; entryId: string }>,
  ownerVersion: string | null,
  pointer: string | null,
  contributors: readonly LocalPreviewDetailContributorV1[],
): LocalPreviewDiagnosticDetailV1 {
  const listed = boundedFact(contributors.map(({ packageId, version, entryId }) => Object.freeze({
    packageId: bounded(packageId),
    version: bounded(version),
    entryId: bounded(entryId),
  })), 0);
  return Object.freeze({
    kind: 'replacement',
    reason,
    packageId: bounded(target.packageId),
    entryId: bounded(target.entryId),
    ownerVersion: bounded(ownerVersion),
    pointer: bounded(pointer),
    contributors: Object.freeze(listed.items),
    omittedContributorCount: listed.omittedCount,
  });
}

type LocalPreviewReplacementCheckCodeV1 = Extract<
  LocalPreviewVerdictDiagnosticCode,
  | 'REPLACEMENT_TARGET_INVALID'
  | 'REPLACEMENT_ORIGINAL_UNAVAILABLE'
  | 'REPLACEMENT_PATCH_INVALID'
  | 'REPLACEMENT_CONFLICT'
  | 'REPLACEMENT_RESULT_INVALID'
  | 'CHARACTER_POOL_SLOT_INVALID'
>;

/**
 * The evidence behind each blocking replacement check of one analysis: each
 * names the target and the exact owner version, a conflict names its JSON
 * Pointer and every contributing package, exact version and patch entry ID.
 */
export function presentLocalPreviewReplacementDetails(
  analysis: LocalPreviewReplacementAnalysis | null,
): Readonly<Partial<Record<LocalPreviewReplacementCheckCodeV1, readonly LocalPreviewDiagnosticDetailV1[]>>> {
  const byCode = new Map<LocalPreviewReplacementCheckCodeV1, LocalPreviewDiagnosticDetailV1[]>();
  const add = (code: LocalPreviewReplacementCheckCodeV1, detail: LocalPreviewDiagnosticDetailV1) => {
    const details = byCode.get(code) ?? [];
    if (details.length < localPreviewViewModelProfileV1.diagnosticDetails) details.push(detail);
    byCode.set(code, details);
  };
  for (const issue of analysis?.issues ?? []) {
    if (issue.kind === 'target') {
      add('REPLACEMENT_TARGET_INVALID', replacementDetail(issue.reason, issue.target, issue.ownerVersion, null, [issue.declaration]));
    } else {
      add('CHARACTER_POOL_SLOT_INVALID', replacementDetail(
        'character-pool-slot',
        { packageId: DAOYUAN_CORE_ID, entryId: issue.entryId },
        issue.coreVersion,
        null,
        [],
      ));
    }
  }
  for (const target of analysis?.targets ?? []) {
    switch (target.status) {
      case 'merged':
        break;
      case 'original-unavailable':
        add('REPLACEMENT_ORIGINAL_UNAVAILABLE', replacementDetail(
          'original-unavailable', target.target, target.ownerVersion, null, target.declarations,
        ));
        break;
      case 'invalid-patch':
        for (const { declaration, failure } of target.failures) {
          add('REPLACEMENT_PATCH_INVALID', replacementDetail(
            'invalid-patch',
            target.target,
            target.ownerVersion,
            failure.reason === 'operation-failed' ? failure.pointer : failure.issues[0]?.pointer ?? null,
            [declaration],
          ));
        }
        break;
      case 'conflict':
        for (const { pointer, contributors } of target.conflicts) {
          add('REPLACEMENT_CONFLICT', replacementDetail('conflict', target.target, target.ownerVersion, pointer, contributors));
        }
        break;
      case 'invalid-result':
        for (const pointer of target.invalidPointers.length > 0 ? target.invalidPointers : [null]) {
          add('REPLACEMENT_RESULT_INVALID', replacementDetail(
            'invalid-result', target.target, target.ownerVersion, pointer, target.declarations,
          ));
        }
        break;
    }
  }
  return Object.freeze(Object.fromEntries([...byCode].map(([code, details]) => [code, Object.freeze(details)])));
}

/**
 * The comparison facts a rejected check recorded, as bounded overlay details:
 * what the Ledger and signed release record against what was observed, or
 * which inventory members differ by ID, kind or order.
 */
export function presentLocalPreviewTavernApplyEvidence(
  evidence: WorkshopTavernApplyPlanFailureEvidenceV1 | undefined,
): readonly LocalPreviewDiagnosticDetailV1[] {
  if (evidence === undefined) return [];
  const facts: LocalPreviewTavernApplyEvidenceFactV1[] = [];
  switch (evidence.kind) {
    case 'regex-identity': {
      facts.push({
        type: 'ledger-regex',
        recordedId: bounded(evidence.ledger.regexId),
        signedId: bounded(evidence.signedRegexId),
      });
      const ids = boundedFact(evidence.candidates.map(({ regexId }) => bounded(regexId)), evidence.omittedCandidateCount);
      facts.push({ type: 'observed-regex', ids: ids.items, omittedCount: ids.omittedCount });
      break;
    }
    case 'entry-inventory': {
      facts.push({ type: 'entry-count', expected: evidence.expectedCount, observed: evidence.observedCount });
      for (const [difference, values, omitted] of [
        ['missing', evidence.missingEntryIds, evidence.omittedMissingCount],
        ['unexpected', evidence.unexpectedEntryIds, evidence.omittedUnexpectedCount],
        ['duplicated', evidence.duplicateEntryIds, evidence.omittedDuplicateCount],
      ] as const) {
        if (values.length + omitted === 0) continue;
        const ids = boundedFact(values.map((value) => bounded(value)), omitted);
        facts.push({ type: 'entries', difference, ids: ids.items, omittedCount: ids.omittedCount });
      }
      if (evidence.kindMismatches.length + evidence.omittedKindMismatchCount > 0) {
        const entries = boundedFact(evidence.kindMismatches, evidence.omittedKindMismatchCount);
        facts.push({
          type: 'kind',
          entries: entries.items.map((entry) => ({ ...entry, entryId: bounded(entry.entryId) })),
          omittedCount: entries.omittedCount,
        });
      }
      if (evidence.orderDiffers) facts.push({ type: 'order' });
      break;
    }
    case 'input-unavailable':
      facts.push({ type: 'unavailable', inputs: evidence.missing });
      break;
  }
  return facts.map((fact) => Object.freeze({ kind: 'tavern-apply-evidence', fact }));
}

/** The rejected Tavern apply check, with its bounded package and entry IDs. */
export function presentLocalPreviewTavernApplyRejection(
  rejection: LocalPreviewTavernApplyRejectionV1,
): LocalPreviewDiagnosticDetailV1 {
  return Object.freeze({
    kind: 'tavern-apply-rejection',
    reason: rejection.reason,
    code: workshopTavernApplyPlanErrorCodeV1(rejection.reason),
    packageId: bounded(rejection.packageId),
    entryId: bounded(rejection.entryId),
  });
}

export type LocalPreviewLocatorTitleVariantV1 = 'id-name-mismatch' | 'multiple-candidates';

/** Null keeps the diagnostic's general title. */
export function locatorDiagnosticTitleVariant(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): LocalPreviewLocatorTitleVariantV1 | null {
  const locators = subjects.filter((subject) => subject.kind === 'entry-locator');
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length === 1)) {
    return 'id-name-mismatch';
  }
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length > 1)) {
    return 'multiple-candidates';
  }
  return null;
}
