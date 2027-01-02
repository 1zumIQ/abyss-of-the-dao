import type { LocalPreviewDiagnosticOverlayViewModelV1 } from './projection-schema';
import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';
import { injectionId } from '@daoyuan/content/workshop-identity';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { isEntrySwitchEditable, type LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';
import type { LocalPreviewDiagnosticSubjectV1 } from '@daoyuan/previewer/domain/actual-state';
import { matchesCardEntrySourceName } from '@daoyuan/previewer/domain/card-entry-name';
import {
  workshopTavernApplyPlanErrorCodeV1,
  type LocalPreviewTavernApplyRejectionV1,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import {
  canRepairInjectionEntry,
  type LocalPreviewReplacementPreview,
  workshopEntryPatchFailureLocation,
  type LocalPreviewReplacementAnalysis,
  type LocalPreviewReplacementIssue,
} from '@daoyuan/previewer/domain/replacements';
import { replacementDiagnosticCode, replacementIssueCode } from '@daoyuan/previewer/domain/verdict';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  LOCAL_PREVIEW_DIRECTORY_ROW_LIMIT,
  LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS,
  localPreviewDiagnosticDetailValueMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';
import { compactText } from './shared';

export type LocalPreviewDiagnosticDetailV1 =
  LocalPreviewDiagnosticOverlayViewModelV1['items'][number]['details'][number];
/** The first details of one finding, and how many the limit leaves out. */
export type LocalPreviewDiagnosticDetailsV1 = Readonly<{
  details: readonly LocalPreviewDiagnosticDetailV1[];
  omittedDetailCount: number;
}>;
/** What the Worker found of Workshop Injection in the captured books. */
export type LocalPreviewProjectionInjection = Readonly<{
  live: DirectoryInjectionStatus | null;
  resets: readonly Readonly<{ target: WorkshopEntryPatchTarget; title: string }>[];
}>;
type LocalPreviewReplacementDetailV1 = Extract<LocalPreviewDiagnosticDetailV1, { kind: 'replacement' }>;
type LocalPreviewDetailContributorV1 = LocalPreviewReplacementDetailV1['contributors'][number];
type LocalPreviewTavernApplyEvidenceFactV1 =
  Extract<LocalPreviewDiagnosticDetailV1, { kind: 'tavern-apply-evidence' }>['fact'];

function boundedFact<Value>(
  values: readonly Value[],
  omitted: number,
  limit: number = LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS,
): Readonly<{
  items: Value[];
  omittedCount: number;
}> {
  return {
    items: values.slice(0, limit),
    omittedCount: omitted + Math.max(0, values.length - limit),
  };
}

function bounded(value: string | number): string;
function bounded(value: string | number | null): string | null;
function bounded(value: string | number | null): string | null {
  return value === null ? null : compactText(String(value), localPreviewDiagnosticDetailValueMaxLengthV1);
}

/** Only locator and environment facts enter this bounded, local UI summary. */
export function presentLocalPreviewDiagnosticSubjects(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): LocalPreviewDiagnosticDetailsV1 {
  const details: LocalPreviewDiagnosticDetailV1[] = [];
  let omittedDetailCount = 0;
  const add = (detail: LocalPreviewDiagnosticDetailV1) => { details.push(detail); };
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
      case 'release-ineligible':
        add(releaseIneligibleDetail(subject.packageId, subject.version, subject.componentIds));
        break;
    }
  }
  return boundedDetails(details, omittedDetailCount);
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
): LocalPreviewDiagnosticDetailsV1 {
  const byRelease = new Map<string, Readonly<{ packageId: string; version: string; componentIds: Set<string> }>>();
  for (const { packageId, version, componentIds } of releases) {
    const key = `${packageId}\u0000${version}`;
    const release = byRelease.get(key) ?? { packageId, version, componentIds: new Set<string>() };
    for (const componentId of componentIds) release.componentIds.add(componentId);
    byRelease.set(key, release);
  }
  return boundedDetails([...byRelease.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([, release]) => releaseIneligibleDetail(release.packageId, release.version, [...release.componentIds].sort())));
}

function boundedDetails(details: readonly LocalPreviewDiagnosticDetailV1[], omitted = 0): LocalPreviewDiagnosticDetailsV1 {
  const { items, omittedCount } = boundedFact(details, omitted, localPreviewViewModelProfileV1.diagnosticDetails);
  return Object.freeze({
    details: Object.freeze(items.map((detail) => Object.freeze(detail))),
    omittedDetailCount: omittedCount,
  });
}

/** Use the proposed switches, so closing or undoing one directory updates Checks immediately. */
export function presentEnabledStaticDirectories(state: LocalPreviewProposalStateV1): LocalPreviewDiagnosticDetailsV1 {
  const directories = state.actual?.core?.staticDirectories;
  if (!directories || !state.core) return boundedDetails([]);
  const entries = workshopEntriesById(state.core.entries);
  return boundedDetails(directories.flatMap(({ entryId, uid, title }) => {
    const entry = entries.get(entryId);
    return entry?.enabled ? [{
      kind: 'static-directory' as const, entryId, uid, title: bounded(title), editable: isEntrySwitchEditable(entry),
    }] : [];
  }));
}

/** The installed entries a reimport returned to the card's original, before the plan restores them. */
export function presentResetInjectionEntries(entries: LocalPreviewProjectionInjection['resets']): LocalPreviewDiagnosticDetailsV1 {
  return boundedDetails(entries.map(({ target, title }) => (
    { kind: 'reset-entry', entryId: bounded(target.entryId), title: bounded(title) }
  )));
}

function replacementDetail(
  reason: LocalPreviewReplacementDetailV1['reason'],
  target: Readonly<{ packageId: string; entryId: string }>,
  ownerVersion: string | null,
  pointer: string | null,
  contributors: readonly LocalPreviewDetailContributorV1[],
  evidence?: Omit<LocalPreviewReplacementDetailV1,
    'kind' | 'reason' | 'packageId' | 'entryId' | 'ownerVersion' | 'pointer' | 'contributors' | 'omittedContributorCount'>,
): LocalPreviewDiagnosticDetailV1 {
  const listed = boundedFact(contributors.map(({ packageId, version, entryId }) => Object.freeze({
    packageId: bounded(packageId),
    version: bounded(version),
    entryId: bounded(entryId),
  })), 0);
  return Object.freeze({
    kind: 'replacement',
    ...evidence,
    reason,
    packageId: bounded(target.packageId),
    entryId: bounded(target.entryId),
    ownerVersion: bounded(ownerVersion),
    pointer: bounded(pointer),
    contributors: Object.freeze(listed.items),
    omittedContributorCount: listed.omittedCount,
  });
}

/** What injection found wrong with one entry, and the other packages that patch it. */
function characterPoolDetail(
  issue: Exclude<LocalPreviewReplacementIssue, { kind: 'target' }>,
  analysis: LocalPreviewReplacementAnalysis,
  preview: LocalPreviewReplacementPreview | null,
): LocalPreviewDiagnosticDetailV1 {
  const target = { packageId: DAOYUAN_CORE_ID, entryId: issue.entryId };
  const patched = analysis.targets.find((item) => item.target.packageId === target.packageId && item.target.entryId === target.entryId);
  const rows = issue.reason === 'directory' ? boundedFact(issue.rows, 0, LOCAL_PREVIEW_DIRECTORY_ROW_LIMIT) : null;
  return replacementDetail(
    issue.reason, target, issue.coreVersion, null,
    patched?.declarations.filter(({ packageId }) => packageId !== injectionId) ?? [],
    {
      ...(preview && canRepairInjectionEntry(preview, issue) && { canRestore: true }),
      ...(issue.source && { source: { ...issue.source, title: bounded(issue.source.title) } }),
      ...(issue.reason === 'directory-binding' && issue.observedTitle !== null
        && { observedTitle: bounded(issue.observedTitle) }),
      ...(rows && {
        rows: rows.items.map(({ name, lines }) => {
          const listed = boundedFact(lines, 0);
          return { name: bounded(name), lines: listed.items, omittedLineCount: listed.omittedCount };
        }),
        omittedRowCount: rows.omittedCount,
      }),
    },
  );
}

type LocalPreviewReplacementCheckCodeV1 = typeof replacementDiagnosticCode[keyof typeof replacementDiagnosticCode];

/**
 * The evidence behind each blocking replacement check of one analysis: each
 * names the target and the exact owner version, a conflict names its JSON
 * Pointer and every contributing package, exact version and patch entry ID.
 */
export function presentLocalPreviewReplacementDetails(
  analysis: LocalPreviewReplacementAnalysis | null,
  preview: LocalPreviewReplacementPreview | null = null,
): Readonly<Partial<Record<LocalPreviewReplacementCheckCodeV1, LocalPreviewDiagnosticDetailsV1>>> {
  const byCode = new Map<LocalPreviewReplacementCheckCodeV1, LocalPreviewDiagnosticDetailV1[]>();
  const add = (code: LocalPreviewReplacementCheckCodeV1, detail: LocalPreviewDiagnosticDetailV1) => {
    const details = byCode.get(code) ?? [];
    details.push(detail);
    byCode.set(code, details);
  };
  for (const issue of analysis?.issues ?? []) {
    add(replacementIssueCode(issue), issue.kind === 'target'
      ? replacementDetail(issue.reason, issue.target, issue.ownerVersion, null, [issue.declaration])
      : characterPoolDetail(issue, analysis!, preview));
  }
  for (const target of analysis?.targets ?? []) {
    switch (target.status) {
      case 'merged':
        break;
      case 'original-unavailable':
        add(replacementDiagnosticCode[target.status], replacementDetail(
          'original-unavailable', target.target, target.ownerVersion, null, target.declarations,
        ));
        break;
      case 'invalid-patch':
        for (const { declaration, failure } of target.failures) {
          const { pointer, ...location } = workshopEntryPatchFailureLocation(failure);
          add(replacementDiagnosticCode[target.status], replacementDetail(
            'invalid-patch',
            target.target,
            target.ownerVersion,
            pointer,
            [declaration],
            { ...location, failure: failure.reason },
          ));
        }
        break;
      case 'conflict':
        for (const { pointer, contributors, ...location } of target.conflicts) {
          add(replacementDiagnosticCode[target.status], replacementDetail('conflict', target.target, target.ownerVersion, pointer, contributors, location));
        }
        break;
      case 'invalid-result':
        for (const pointer of target.invalidPointers.length > 0 ? target.invalidPointers : [null]) {
          add(replacementDiagnosticCode[target.status], replacementDetail(
            'invalid-result', target.target, target.ownerVersion, pointer, target.declarations,
          ));
        }
        break;
    }
  }
  return Object.freeze(Object.fromEntries([...byCode].map(([code, details]) => [code, boundedDetails(details)])));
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
  entryTitle: string | null,
): LocalPreviewDiagnosticDetailV1 {
  return Object.freeze({
    kind: 'tavern-apply-rejection',
    reason: rejection.reason,
    code: workshopTavernApplyPlanErrorCodeV1(rejection.reason),
    packageId: bounded(rejection.packageId),
    entryId: bounded(rejection.entryId),
    entryTitle: bounded(entryTitle),
    ...(rejection.evidence && { evidence: rejection.evidence }),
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
