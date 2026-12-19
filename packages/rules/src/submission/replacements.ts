import 'server-only';
import { isCardOwner } from '@daoyuan/content/workshop-identity';

import { effectiveReplacementSchema } from '@daoyuan/rules/entry/effective';

import { authoredPatchImageFailure, replacementImagePatch, replacementOwnerIssue, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import {
  workshopReplacementEntries,
  workshopEntriesById,
} from '@daoyuan/domain/entry-content/facts';

import {
  mergeEvaluatedEntryPatches,
  workshopEntryPatchTargetKey,
  type TextEdit,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { replacementOwnerNeedsPin, replacementOwnerVersion, semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  trustedCardOwnerEntries,
  trustedCardOwnerIds,
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { groupReplacementDeclarations, replacementTargetIssue, type ReplacementOwnerEntry } from '@daoyuan/domain/resolution/replacement-targets';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { evaluateSubmissionReplacement } from '@daoyuan/domain/submission/content';
import type { StoredValidationSnapshotData, ValidationSnapshotDataV3 } from '@daoyuan/domain/submission/validation-snapshot';
import type { ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

import { entryLocator, ruleFinding } from './findings';

/** One exact original a replacement is evaluated against. */
export type WorkshopReplacementOriginalRequest = Readonly<{
  target: WorkshopEntryPatchTarget;
  /** The exact owner version: a core version for `daoyuan.core`, otherwise a release version. */
  ownerVersion: string;
}>;

/**
 * The target's exact original as published Entry Content of its kind, or why
 * the caller cannot supply it (for example a withdrawn release or a card
 * version whose source it does not hold).
 */
export type WorkshopReplacementOriginal =
  | Readonly<{ kind: WorkshopEntryKind; ownerVersion: string; content: WorkshopEntryPatchJson }>
  | Readonly<{ unavailable: string }>;

/**
 * Read-only port through which the validation caller supplies the originals
 * that replacements patch: registered card source for `daoyuan.core` and
 * verified ReleaseDocument content for package entries. Rules never load
 * them. The port is synchronous: the caller reads the originals that
 * `workshopReplacementOriginalRequests` lists before rules run, and
 * `createWorkshopReplacementOriginals` serves them.
 */
export type WorkshopReplacementOriginals = Readonly<{
  declarations?: readonly PreparedReplacement[];
  get(request: WorkshopReplacementOriginalRequest): WorkshopReplacementOriginal;
}>;

/**
 * What the submission ruleset reads: the frozen, materialized snapshot and,
 * when the submission has replacements, the port that supplies their
 * originals. Without the port every original counts as unavailable, so a
 * replacement can never pass unchecked.
 */
export type WorkshopValidationRuleInput = ValidationSnapshotDataV3 & Readonly<{
  replacementOriginals?: WorkshopReplacementOriginals;
}>;

type SnapshotEntry = ValidationSnapshotDataV3['draft']['data']['entries'][string];
type OriginalSnapshot = StoredValidationSnapshotData | ValidationSnapshotDataV3;

/** One successful evaluation of a replacement against one exact owner version. */
export type WorkshopReplacementEvaluation = Readonly<{
  textEdits?: readonly TextEdit[] | undefined;
  ownerVersion: string;
  original: WorkshopEntryPatchJson;
  content: WorkshopEntryPatchJson;
}>;

export type WorkshopReplacementAnalysis = Readonly<{
  entryId: string;
  kind: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  findings: readonly ValidationRuleFindingV1[];
  evaluation: WorkshopReplacementEvaluation | null;
}>;

/** The merged result of several replacements of one submission that share a target. */
export type WorkshopReplacementMerge = Readonly<{
  kind: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  entryIds: readonly string[];
  ownerVersion: string;
  original: WorkshopEntryPatchJson;
  content: WorkshopEntryPatchJson;
}>;

export type WorkshopSubmissionReplacementAnalysis = Readonly<{
  replacements: readonly WorkshopReplacementAnalysis[];
  merges: readonly WorkshopReplacementMerge[];
  /** Merge conflicts and invalid merged content, located at the contributing entries. */
  mergeFindings: readonly ValidationRuleFindingV1[];
}>;

/** The frozen trusted catalog at its current reader version. */
export function snapshotTrustedCatalog(snapshot: OriginalSnapshot): TrustedCatalogSnapshotDataV2 {
  return snapshot.trustedCatalog.schemaVersion === 2
    ? snapshot.trustedCatalog.data
    : trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data;
}

/** Review and validation use the highest available match in the same frozen catalog. */
function ownerBaseline(catalog: TrustedCatalogSnapshotDataV2, ownerId: string, range: string) {
  if (isCardOwner(ownerId)) {
    const version = replacementOwnerVersion(catalog.cardManifests
      .filter(card => trustedCardOwnerIds(card).includes(ownerId))
      .map(card => card.coreVersion), range);
    const card = catalog.cardManifests.find(candidate => candidate.coreVersion === version);
    if (!card) return undefined;
    return { version: card.coreVersion, entries: workshopEntriesById(trustedCardOwnerEntries(card, ownerId)) };
  }
  const owner = catalog.packages.find(candidate => candidate.id === ownerId);
  if (owner?.availability !== 'available') return undefined;
  const available = owner.releases.filter(release => release.availability === 'available');
  const version = replacementOwnerVersion(available.map(release => release.version), range);
  const release = available.find(candidate => candidate.version === version);
  if (!release) return undefined;
  return { version: release.version, entries: workshopEntriesById(release.entries) };
}

function targetName(target: WorkshopEntryPatchTarget): string {
  return `${target.packageId} ${target.entryId}`;
}

function contentPointer(pointer: string): string {
  return `/content${pointer}`;
}

function patchFailureFindings(
  entryId: string,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
  failure: WorkshopEntryPatchFailure,
): ValidationRuleFindingV1[] {
  const at = `${targetName(target)} at ${ownerVersion}`;
  switch (failure.reason) {
    case 'text-base-mismatch':
    case 'text-patch-invalid':
    case 'text-body-changed':
      return [ruleFinding(
        failure.reason === 'text-base-mismatch' ? 'replacement_text_base_mismatch' : 'replacement_text_invalid',
        failure.reason === 'text-base-mismatch'
          ? `The text patch authored at ${failure.baseVersion} does not match the original of ${at}`
          : failure.reason === 'text-body-changed'
            ? 'JSON Patch and textPatch cannot both edit the body'
            : `The text patch does not match the declared lines of ${at}`,
        entryLocator(entryId, contentPointer(failure.pointer)),
      )];
    case 'operation-failed':
      return [ruleFinding(
        'replacement_patch_operation_failed',
        `Patch operation ${failure.operationIndex} (${failure.pointer || '/'}) fails on ${at}: ${failure.message}`,
        entryLocator(entryId, `/patch/${failure.operationIndex}`),
      )];
    case 'identity-changed':
      return failure.issues.map((issue) => ruleFinding(
        'replacement_identity_changed',
        `The patch changes ${issue.pointer}, which identifies ${at}`,
        entryLocator(entryId, contentPointer(issue.pointer)),
      ));
    case 'content-invalid':
      return failure.issues.map((issue) => ruleFinding(
        'replacement_content_invalid',
        `The patched ${at} is not valid content: ${issue.message}`,
        entryLocator(entryId, contentPointer(issue.pointer)),
      ));
  }
}

type ReplacementEntry = Extract<SnapshotEntry, Readonly<{ operation: 'replace' }>>;

type OwnerSelection =
  | Readonly<{ status: 'self-target' | 'dependency-missing' | 'range-invalid' }>
  | Readonly<{ status: 'selected'; range: string; owner: ReturnType<typeof ownerBaseline> }>;

/**
 * Which exact owner versions one replacement is evaluated against, or why it
 * is not evaluated at all. An invalid range is reported once, by the
 * relation rules.
 */
function selectOwnerBaseline(
  input: OriginalSnapshot,
  catalog: TrustedCatalogSnapshotDataV2,
  ownerId: string,
): OwnerSelection {
  const range = input.draft.data.dependencies[ownerId];
  const issue = replacementOwnerIssue(input.packageId, ownerId, range !== undefined);
  if (issue) return { status: issue };
  const parsed = semverRangeSchema.safeParse(range);
  if (!parsed.success) return { status: 'range-invalid' };
  return { status: 'selected', range: parsed.data, owner: ownerBaseline(catalog, ownerId, parsed.data) };
}

type TargetIssue = NonNullable<ReturnType<typeof replacementTargetIssue>>;

function targetIssueMessage(issue: TargetIssue, at: string, ownerEntry: ReplacementOwnerEntry | undefined, kind: WorkshopEntryKind): string {
  switch (issue) {
    case 'target-missing':
      return `The target ${at} does not exist`;
    case 'target-is-replacement':
      return `The target ${at} is itself a replacement; target the entry it patches instead`;
    case 'target-kind-mismatch':
      return `The target ${at} is a ${ownerEntry?.kind ?? 'different'} entry, not a ${kind} entry`;
  }
}

type StoredReplacement = Extract<StoredValidationSnapshotData['draft']['data']['entries'][string], { operation: 'replace' }>;
type PreparedReplacement<Entry = ReplacementEntry> = WorkshopReplacementAnalysis
  | (WorkshopReplacementOriginalRequest & { entryId: string; entry: Entry });

function prepareReplacement<Entry extends ReplacementEntry | StoredReplacement>(
  selection: OwnerSelection,
  entryId: string,
  entry: Entry,
): PreparedReplacement<Entry> {
  const { target } = entry;
  const kind: WorkshopEntryKind = entry.type;
  const base = { entryId, kind, target };
  const targetLocator = entryLocator(entryId, '/target/packageId');
  switch (selection.status) {
    case 'self-target':
      return {
        ...base,
        evaluation: null,
        findings: [ruleFinding(
          'replacement_self_target',
          'A replacement cannot target an entry of its own package; edit that entry directly',
          targetLocator,
        )],
      };
    case 'dependency-missing':
      return {
        ...base,
        evaluation: null,
        findings: [ruleFinding(
          'replacement_owner_dependency_missing',
          `A replacement requires a direct dependency on its target owner ${target.packageId}`,
          targetLocator,
        )],
      };
    case 'range-invalid':
      return { ...base, evaluation: null, findings: [] };
    case 'selected':
      break;
  }
  const { range, owner } = selection;
  // Frozen submission lookups need only the target. Validation checks the owner
  // pin against the materialized patch before the submission is created.
  if (!('source' in entry) && replacementOwnerNeedsPin(entry, range)) {
    return { ...base, evaluation: null, findings: [ruleFinding(
      'replacement_script_target_invalid',
      'Pin a script replacement to the exact owner version under review.',
      targetLocator,
    )] };
  }
  if (!owner) {
    return {
      ...base,
      evaluation: null,
      findings: [ruleFinding(
        'replacement_owner_unavailable',
        `No trusted version of ${target.packageId} satisfies ${range}, so the target cannot be checked`,
        targetLocator,
      )],
    };
  }

  const targetEntry = owner.entries.get(target.entryId);
  const issue = replacementTargetIssue(targetEntry, kind);
  if (issue) return { ...base, evaluation: null, findings: [ruleFinding(
    `replacement_${issue.replaceAll('-', '_')}`,
    targetIssueMessage(issue, `${targetName(target)} at ${owner.version}`, targetEntry, kind),
    entryLocator(entryId, '/target/entryId'),
  )] };
  return { entryId, target, ownerVersion: owner.version, entry };
}

function evaluateReplacement(
  input: WorkshopValidationRuleInput,
  prepared: PreparedReplacement,
  bodyHashes: Map<string, string>,
): WorkshopReplacementAnalysis {
  if (!('ownerVersion' in prepared)) return prepared;
  const { ownerVersion, entryId, target, entry } = prepared;
  const base = { entryId, target, kind: entry.type };
  const original = input.replacementOriginals?.get({ target, ownerVersion });
  const result = original && !('unavailable' in original) && original.ownerVersion === ownerVersion
    ? evaluateSubmissionReplacement(entry, original, bodyHashes)
    : null;
  if (!result) {
    const reason = original && 'unavailable' in original ? original.unavailable : 'no matching original was supplied';
    return { ...base, evaluation: null, findings: [ruleFinding(
      'replacement_original_unavailable',
      `The original of ${targetName(target)} at ${ownerVersion} is unavailable (${reason})`,
      entryLocator(entryId, '/target'),
    )] };
  }
  const { evaluation } = result;
  if (!evaluation.ok) return {
    ...base, evaluation: null, findings: patchFailureFindings(entryId, target, ownerVersion, evaluation.failure),
  };
  const imageIssue = replacementImagePatch(entry.type, entry) ? authoredPatchImageFailure(result.original, evaluation.content) : null;
  if (imageIssue?.reason === 'image-provenance') {
    return { ...base, evaluation: null, findings: [ruleFinding(
      'replacement_content_invalid',
      'A new image must use a managed asset of the declaring package',
      entryLocator(entryId, contentPointer(imageIssue.pointer)),
    )] };
  }
  return { ...base, findings: [], evaluation: {
    ownerVersion, original: result.original, content: evaluation.content, textEdits: evaluation.textEdits,
  } };
}

function requestKey({ target, ownerVersion }: WorkshopReplacementOriginalRequest): string {
  return `${workshopEntryPatchTargetKey(target)}\u0000${ownerVersion}`;
}

/** Resolve every declaration once and share its frozen baseline with the rules. */
function prepareEntries<Entry extends SnapshotEntry | StoredValidationSnapshotData['draft']['data']['entries'][string]>(
  input: OriginalSnapshot,
  values: Readonly<Record<string, Entry>>,
) {
  const entries = workshopReplacementEntries(values);
  const catalog = entries.length ? snapshotTrustedCatalog(input) : null;
  const owners = new Map<string, OwnerSelection>();
  const declarations = catalog ? entries.map(([id, entry]) => {
    const ownerId = entry.target.packageId;
    const selection = owners.get(ownerId) ?? selectOwnerBaseline(input, catalog, ownerId);
    owners.set(ownerId, selection);
    return prepareReplacement(selection, id, entry);
  }) : [];
  const requests = new Map<string, WorkshopReplacementOriginalRequest>();
  for (const declaration of declarations) {
    if (!('ownerVersion' in declaration)) continue;
    const { target, ownerVersion } = declaration;
    requests.set(workshopEntryPatchTargetKey(target), { target, ownerVersion });
  }
  return {
    declarations,
    requests: [...requests].sort(([a], [b]) => compareBinaryText(a, b)).map(([, request]) => request),
  };
}

export function prepareSubmissionReplacements(input: ValidationSnapshotDataV3) {
  return prepareEntries(input, input.draft.data.entries);
}

export function workshopReplacementOriginalRequests(input: OriginalSnapshot) {
  return prepareEntries<OriginalSnapshot['draft']['data']['entries'][string]>(input, input.draft.data.entries).requests;
}

/**
 * The port over originals a caller has already read, keyed by target and
 * exact owner version. A request it was not given is unavailable. Giving one
 * request twice is a caller error.
 */
export function createWorkshopReplacementOriginals(
  entries: Iterable<readonly [WorkshopReplacementOriginalRequest, WorkshopReplacementOriginal]>,
  declarations?: readonly PreparedReplacement[],
): WorkshopReplacementOriginals {
  const originals = new Map<string, WorkshopReplacementOriginal>();
  for (const [request, original] of entries) {
    const key = requestKey(request);
    if (originals.has(key)) {
      throw new TypeError(`Replacement original ${targetName(request.target)} at ${request.ownerVersion} was supplied twice`);
    }
    originals.set(key, original);
  }
  return Object.freeze({
    ...(declarations && { declarations }),
    get: (request: WorkshopReplacementOriginalRequest) => originals.get(requestKey(request)) ?? { unavailable: 'not supplied' },
  });
}

function mergeReplacements(
  input: WorkshopValidationRuleInput,
  replacements: readonly WorkshopReplacementAnalysis[],
): Pick<WorkshopSubmissionReplacementAnalysis, 'merges' | 'mergeFindings'> {
  const groups = groupReplacementDeclarations(replacements, ({ entryId }) => ({
    packageId: input.packageId, entryId, loadOrder: 0,
  }));
  const merges: WorkshopReplacementMerge[] = [];
  const mergeFindings: ValidationRuleFindingV1[] = [];
  for (const group of groups) {
    // Each member that failed on its own already has its findings.
    if (group.length < 2 || group.some(({ evaluation }) => !evaluation)) continue;
    const first = group[0]!;
    const { original, ownerVersion } = first.evaluation!;
    const result = mergeEvaluatedEntryPatches({
      original,
      evaluations: group.map(({ entryId, evaluation }) => ({
        declaration: { packageId: input.packageId, version: input.draft.data.version, entryId, loadOrder: 0 },
        textEdits: evaluation!.textEdits,
        content: evaluation!.content,
      })),
      contentSchema: effectiveReplacementSchema(first.kind, 'authored'),
    });
    const at = `${targetName(first.target)} at ${ownerVersion}`;
    if (result.status === 'merged') {
      merges.push({
        kind: first.kind,
        target: first.target,
        entryIds: group.map(({ entryId }) => entryId),
        ownerVersion,
        original,
        content: result.content,
      });
    } else if (result.status === 'conflict') {
      for (const conflict of result.conflicts) {
        const [located, ...related] = conflict.contributors.map(({ entryId }) => entryId).sort(compareBinaryText);
        const position = conflict.line && { line: conflict.line, column: 1 };
        mergeFindings.push(ruleFinding(
          'replacement_conflict',
          `Replacements ${[located, ...related].join(', ')} set ${conflict.pointer || '/'}${conflict.line ? ` line ${conflict.line}` : ''} of ${at} to values that cannot coexist`,
          entryLocator(located!, contentPointer(conflict.pointer)),
          {
            relatedLocators: related.map(entryId => entryLocator(entryId, contentPointer(conflict.pointer))),
            ...(position && { textRange: { start: position, end: position } }),
          },
        ));
      }
    } else if (result.status === 'invalid-result') {
      const [located, ...related] = result.contributors.map(({ entryId }) => entryId).sort(compareBinaryText);
      for (const issue of result.issues) {
        mergeFindings.push(ruleFinding(
          'replacement_merged_content_invalid',
          `Replacements ${[located, ...related].join(', ')} together make ${at} invalid: ${issue.message}`,
          entryLocator(located!, contentPointer(issue.pointer)),
          { relatedLocators: related.map((entryId) => entryLocator(entryId, contentPointer(issue.pointer))) },
        ));
      }
    }
  }
  return { merges, mergeFindings };
}

// The runner deep-freezes its input once; several rules share one analysis.
const frozenAnalyses = new WeakMap<object, WorkshopSubmissionReplacementAnalysis>();

/**
 * Checks the frozen review baseline once per declaration and merges by target. The
 * originals come only from the input's port.
 */
export function analyzeSubmissionReplacements(
  input: WorkshopValidationRuleInput,
): WorkshopSubmissionReplacementAnalysis {
  const reusable = Object.isFrozen(input);
  const cached = reusable ? frozenAnalyses.get(input) : undefined;
  if (cached) return cached;
  const declarations = input.replacementOriginals?.declarations ?? prepareSubmissionReplacements(input).declarations;
  const bodyHashes = new Map<string, string>();
  const replacements = declarations.map(declaration => evaluateReplacement(input, declaration, bodyHashes));
  const analysis = Object.freeze({ replacements, ...mergeReplacements(input, replacements) });
  if (reusable) frozenAnalyses.set(input, analysis);
  return analysis;
}
