import 'server-only';

import semver from 'semver';

import { authoredPatchImageFailure, workshopPatchedEntryContentSchemaAt } from '@daoyuan/domain/entry-content';
import {
  workshopEntryIdentityPointers,
  requiresExactReplacementOwner,
  workshopReplacementEntries,
  workshopScriptEntrySources,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryContentVersion, WorkshopEntryKindAt } from '@daoyuan/domain/entry-content';

/** Kinds of every readable entry-content version. */
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;
import {
  evaluateWorkshopEntryPatch,
  mergeEvaluatedEntryPatches,
  DAOYUAN_CORE_ID,
  workshopEntryPatchTargetKey,
  type WorkshopEntryPatch,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  trustedCardCoreEntries,
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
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
  ownerVersion: string;
  original: WorkshopEntryPatchJson;
  content: WorkshopEntryPatchJson;
}>;

export type WorkshopReplacementAnalysis = Readonly<{
  entryId: string;
  kind: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  patch: WorkshopEntryPatch;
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

type OwnerEntry = Readonly<{ kind: string; operation: 'add' | 'replace' }> | undefined;

/** Review and validation use the highest available match in the same frozen catalog. */
function ownerBaseline(catalog: TrustedCatalogSnapshotDataV2, ownerId: string, range: string, entryId: string) {
  if (ownerId === DAOYUAN_CORE_ID) {
    const version = semver.maxSatisfying(catalog.cardManifests.map(card => card.coreVersion), range);
    const card = catalog.cardManifests.find(candidate => candidate.coreVersion === version);
    if (!card) return undefined;
    const entry = trustedCardCoreEntries(card).find(candidate => candidate.entryId === entryId);
    return { version: card.coreVersion, entry: entry && { kind: entry.kind, operation: 'add' as const } };
  }
  const owner = catalog.packages.find(candidate => candidate.id === ownerId);
  if (owner?.availability !== 'available') return undefined;
  const available = owner.releases.filter(release => release.availability === 'available');
  const version = semver.maxSatisfying(available.map(release => release.version), range);
  const release = available.find(candidate => candidate.version === version);
  if (!release) return undefined;
  const entry = release.entries.find(candidate => candidate.entryId === entryId);
  return { version: release.version, entry: entry && {
    kind: entry.kind, operation: entry.operation === 'replace' ? 'replace' as const : 'add' as const,
  } };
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
  target: WorkshopEntryPatchTarget,
): OwnerSelection {
  if (target.packageId === input.packageId) return { status: 'self-target' };
  const range = input.draft.data.dependencies[target.packageId];
  if (range === undefined) return { status: 'dependency-missing' };
  if (!semverRangeSchema.safeParse(range).success) return { status: 'range-invalid' };
  return { status: 'selected', range, owner: ownerBaseline(catalog, target.packageId, range, target.entryId) };
}

type TargetIssue = 'replacement_target_missing' | 'replacement_target_is_replacement' | 'replacement_target_kind_mismatch';

/** Why an owner version's entry cannot be a target of a replacement of `kind`, if it cannot. */
function targetIssue(ownerEntry: OwnerEntry, kind: WorkshopEntryKind): TargetIssue | null {
  if (ownerEntry === undefined) return 'replacement_target_missing';
  if (ownerEntry.operation === 'replace') return 'replacement_target_is_replacement';
  return ownerEntry.kind === kind ? null : 'replacement_target_kind_mismatch';
}

function targetIssueMessage(issue: TargetIssue, at: string, ownerEntry: OwnerEntry, kind: WorkshopEntryKind): string {
  switch (issue) {
    case 'replacement_target_missing':
      return `The target ${at} does not exist`;
    case 'replacement_target_is_replacement':
      return `The target ${at} is itself a replacement; target the entry it patches instead`;
    case 'replacement_target_kind_mismatch':
      return `The target ${at} is a ${ownerEntry?.kind ?? 'different'} entry, not a ${kind} entry`;
  }
}

function analyzeReplacement(
  input: WorkshopValidationRuleInput,
  catalog: TrustedCatalogSnapshotDataV2,
  entryId: string,
  entry: ReplacementEntry,
): WorkshopReplacementAnalysis {
  const { target } = entry;
  const kind: WorkshopEntryKind = entry.type;
  const base = { entryId, kind, target, patch: entry.patch };
  const targetLocator = entryLocator(entryId, '/target/packageId');
  const selection = selectOwnerBaseline(input, catalog, target);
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
  if (requiresExactReplacementOwner(entry) && !semver.valid(range)) {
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

  const issue = targetIssue(owner.entry, kind);
  if (issue) return { ...base, evaluation: null, findings: [ruleFinding(
    issue,
    targetIssueMessage(issue, `${targetName(target)} at ${owner.version}`, owner.entry, kind),
    entryLocator(entryId, '/target/entryId'),
  )] };
  const original = input.replacementOriginals?.get({ target, ownerVersion: owner.version });
  if (!original || 'unavailable' in original || original.kind !== kind || original.ownerVersion !== owner.version) {
    const reason = original && 'unavailable' in original ? original.unavailable : 'no matching original was supplied';
    return { ...base, evaluation: null, findings: [ruleFinding(
      'replacement_original_unavailable',
      `The original of ${targetName(target)} at ${owner.version} is unavailable (${reason})`,
      entryLocator(entryId, '/target'),
    )] };
  }
  const evaluation = evaluateWorkshopEntryPatch({
    original: original.content,
    patch: entry.patch,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: workshopPatchedEntryContentSchemaAt(input.draft.data.contentVersion, kind, 'authored'),
  });
  if (!evaluation.ok) return {
    ...base, evaluation: null, findings: patchFailureFindings(entryId, target, owner.version, evaluation.failure),
  };
  const imageIssue = authoredPatchImageFailure(
    original.content, evaluation.content, entry.patch, new Set(Object.keys(input.draft.data.assets)),
  );
  if (imageIssue?.reason === 'image-provenance') {
    return { ...base, evaluation: null, findings: [ruleFinding(
      'replacement_content_invalid',
      'A new image must use a managed asset of the declaring package',
      entryLocator(entryId, contentPointer(imageIssue.pointer)),
    )] };
  }
  return { ...base, findings: [], evaluation: {
    ownerVersion: owner.version, original: original.content, content: evaluation.content,
  } };
}

function requestKey({ target, ownerVersion }: WorkshopReplacementOriginalRequest): string {
  return `${workshopEntryPatchTargetKey(target)}\u0000${ownerVersion}`;
}

/** One request per target on the frozen review baseline, in binary target order. */
export function workshopReplacementOriginalRequests(
  input: OriginalSnapshot,
): readonly WorkshopReplacementOriginalRequest[] {
  const declared = workshopReplacementEntries<OriginalSnapshot['draft']['data']['entries'][string]>(input.draft.data.entries);
  if (!declared.length) return [];
  const catalog = snapshotTrustedCatalog(input);
  const requests = new Map<string, WorkshopReplacementOriginalRequest>();
  for (const [, entry] of declared) {
    const selection = selectOwnerBaseline(input, catalog, entry.target);
    if (selection.status !== 'selected' || !selection.owner || targetIssue(selection.owner.entry, entry.type)) continue;
    if (requiresExactReplacementOwner(entry) && !semver.valid(selection.range)) continue;
    requests.set(workshopEntryPatchTargetKey(entry.target), { target: entry.target, ownerVersion: selection.owner.version });
  }
  return [...requests].sort(([a], [b]) => compareBinaryText(a, b)).map(([, request]) => request);
}

/**
 * The port over originals a caller has already read, keyed by target and
 * exact owner version. A request it was not given is unavailable. Giving one
 * request twice is a caller error.
 */
export function createWorkshopReplacementOriginals(
  entries: Iterable<readonly [WorkshopReplacementOriginalRequest, WorkshopReplacementOriginal]>,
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
    get: (request: WorkshopReplacementOriginalRequest) => originals.get(requestKey(request)) ?? { unavailable: 'not supplied' },
  });
}

function mergeReplacements(
  input: WorkshopValidationRuleInput,
  replacements: readonly WorkshopReplacementAnalysis[],
): Pick<WorkshopSubmissionReplacementAnalysis, 'merges' | 'mergeFindings'> {
  const groups = new Map<string, WorkshopReplacementAnalysis[]>();
  for (const replacement of replacements) {
    const key = workshopEntryPatchTargetKey(replacement.target);
    groups.set(key, [...(groups.get(key) ?? []), replacement]);
  }
  const merges: WorkshopReplacementMerge[] = [];
  const mergeFindings: ValidationRuleFindingV1[] = [];
  for (const group of groups.values()) {
    // Each member that failed on its own already has its findings.
    if (group.length < 2 || group.some(({ findings }) => findings.length > 0)) continue;
    const first = group[0]!;
    const baseline = first.evaluation;
    if (!baseline) continue;
    const { original, ownerVersion } = baseline;
    const result = mergeEvaluatedEntryPatches({
      original,
      evaluations: group.map(({ entryId, patch, evaluation }) => ({
        declaration: { packageId: input.packageId, version: input.draft.data.version, entryId, loadOrder: 0, patch },
        content: evaluation!.content,
      })),
      identityPointers: workshopEntryIdentityPointers(first.kind),
      contentSchema: workshopPatchedEntryContentSchemaAt(input.draft.data.contentVersion, first.kind, 'authored'),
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
        mergeFindings.push(ruleFinding(
          'replacement_conflict',
          `Replacements ${[located, ...related].join(', ')} set ${conflict.pointer || '/'} of ${at} to values that cannot coexist`,
          entryLocator(located!, contentPointer(conflict.pointer)),
          { relatedLocators: related.map((entryId) => entryLocator(entryId, contentPointer(conflict.pointer))) },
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
  const declared = workshopReplacementEntries<SnapshotEntry>(input.draft.data.entries);
  const catalog = declared.length === 0 ? null : snapshotTrustedCatalog(input);
  const replacements = catalog === null
    ? []
    : declared.map(([entryId, entry]) => analyzeReplacement(input, catalog, entryId, entry));
  const analysis = Object.freeze({ replacements, ...mergeReplacements(input, replacements) });
  if (reusable) frozenAnalyses.set(input, analysis);
  return analysis;
}

export class WorkshopReplacementSourceUnavailableError extends TypeError {
  override readonly name = 'WorkshopReplacementSourceUnavailableError';
}

/**
 * Each script entry's reviewed code, sorted by entry ID, as Script Review
 * analyses it: an addition's own code, and for a script replacement the code
 * of its patched target at the highest owner version it was checked against.
 * A replacement whose patched result is unavailable cannot be submitted (the
 * replacement rule blocks it), so asking for its source throws.
 */
export function workshopSubmissionScriptEntrySources(
  input: WorkshopValidationRuleInput,
): readonly Readonly<{ entryId: string; content: string }>[] {
  const analysis = analyzeSubmissionReplacements(input);
  const entries = input.draft.data.entries;
  return workshopScriptEntrySources(
    entries as Parameters<typeof workshopScriptEntrySources>[0],
    (entryId) => {
      const replacement = analysis.replacements.find((candidate) => candidate.entryId === entryId);
      const content = replacement?.evaluation?.content;
      const code = typeof content === 'object' && content !== null && !Array.isArray(content)
        ? content.content
        : undefined;
      if (typeof code !== 'string') {
        throw new WorkshopReplacementSourceUnavailableError(
          `Script replacement ${entryId} has no checked patched result`,
        );
      }
      return code;
    },
  );
}
