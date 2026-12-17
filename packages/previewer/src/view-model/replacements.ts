import { DAOYUAN_CORE_ID } from '@daoyuan/domain/card-manifest';

import {
  workshopEntryPatchFailurePointer,
  type LocalPreviewReplacementAnalysis,
  type WorkshopEntryMergedChange,
  type LocalPreviewReplacementObservation,
  type LocalPreviewReplacementPreview,
  type LocalPreviewReplacementTargetStatus,
  type LocalPreviewReplacementTarget,
} from '@daoyuan/previewer/domain/replacements';
import { replacementDiagnosticCode, type LocalPreviewVerdictDiagnosticCode } from '@daoyuan/previewer/domain/verdict';

import { localPreviewViewModelProfileV1 } from './profile';
import {
  compareViewModelText,
  localPreviewViewModelNodeId,
  localPreviewViewModelRelationTargetKind,
  type LocalPreviewViewModelNodeLabelV1,
} from './shared';

/** One `replace` entry of one exact release, as the preview names its provider. */
export type LocalPreviewReplacementDeclarationViewModel = Readonly<{
  packageId: string;
  nodeId: string;
  version: string;
  /** The patch's own entry ID: it identifies the declaration, never a physical entry. */
  entryId: string;
  label: LocalPreviewViewModelNodeLabelV1;
}>;

/**
 * One existing entry patched in place, as the configuration preview shows it.
 * Bodies stay in the Worker: the target lists its providers, the pointers
 * their merged results change or contest, and how the captured content
 * compares with the content the proposal expects.
 */
export type LocalPreviewReplacementTargetViewModel = Readonly<{
  target: Readonly<{ packageId: string; entryId: string }>;
  /** The node that owns the physical entry: the core or a package. */
  ownerNodeId: string;
  ownerLabel: LocalPreviewViewModelNodeLabelV1;
  kind: string;
  /** The exact owner version the patches apply to; the installed one when no provider remains. */
  ownerVersion: string;
  /**
   * The proposed merge result. `original` means the last provider leaves while
   * the owner stays, so the published original is written back.
   */
  status: LocalPreviewReplacementTargetStatus | 'original';
  /** How the providers and expected content change from the installed configuration. */
  change: 'added' | 'changed' | 'preserved' | 'removed';
  /** Proposed providers in merge order (resolver load order, then binary entry ID); installed ones when removed. */
  declarations: readonly LocalPreviewReplacementDeclarationViewModel[];
  changes: readonly WorkshopEntryMergedChange[];
  conflicts: readonly WorkshopEntryMergedChange[];
  /** Declarations whose own patch cannot apply to the original, with the failing pointer when one is known. */
  invalidPatches: readonly Readonly<{
    packageId: string;
    version: string;
    entryId: string;
    reason: 'operation-failed' | 'identity-changed' | 'content-invalid';
    pointer: string | null;
  }>[];
  /** Pointers at which the merged content fails validation. */
  invalidPointers: readonly string[];
  /** Pointers listed beyond the display limit, across the four lists above. */
  omittedPointerCount: number;
  /** The captured content against the expected content; null when the target is not observed. */
  observation: LocalPreviewReplacementObservation | null;
  /** The player asked to restore this target's local edits on the next save. */
  restorePending: boolean;
  /** Whether "Restore local edits" can plan a write for this entry now. */
  canRestore: boolean;
}>;

/** Pointers each target lists before the rest are only counted. */
export const LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1 = 16;

function addCode(
  codes: Map<string, Set<LocalPreviewVerdictDiagnosticCode>>,
  ownerId: string,
  code: LocalPreviewVerdictDiagnosticCode,
): void {
  const ownerCodes = codes.get(ownerId) ?? new Set();
  ownerCodes.add(code);
  codes.set(ownerId, ownerCodes);
}

/**
 * The blocking replacement findings each owner or provider takes part in, by
 * owner ID, so the map marks every node a finding names.
 */
export function localPreviewReplacementNodeCodes(
  analysis: LocalPreviewReplacementAnalysis | null,
): ReadonlyMap<string, readonly LocalPreviewVerdictDiagnosticCode[]> {
  const codes = new Map<string, Set<LocalPreviewVerdictDiagnosticCode>>();
  for (const target of analysis?.targets ?? []) {
    if (target.status === 'merged') continue;
    const code = replacementDiagnosticCode[target.status];
    addCode(codes, target.target.packageId, code);
    for (const { packageId } of target.declarations) addCode(codes, packageId, code);
  }
  for (const issue of analysis?.issues ?? []) {
    const code = replacementDiagnosticCode[issue.kind];
    if (issue.kind === 'target') {
      addCode(codes, issue.declaration.packageId, code);
      if (issue.ownerVersion !== null) addCode(codes, issue.target.packageId, code);
    } else {
      addCode(codes, DAOYUAN_CORE_ID, code);
    }
  }
  return new Map([...codes].map(([ownerId, ownerCodes]) => (
    [ownerId, Object.freeze([...ownerCodes].sort(compareViewModelText))] as const
  )));
}

function sameDeclarations(left: LocalPreviewReplacementTarget, right: LocalPreviewReplacementTarget): boolean {
  return left.declarations.length === right.declarations.length
    && left.declarations.every((declaration, index) => {
      const other = right.declarations[index]!;
      return declaration.packageId === other.packageId
        && declaration.version === other.version
        && declaration.entryId === other.entryId;
    })
    && left.ownerVersion === right.ownerVersion;
}

type PointerBudget = { remaining: number; omitted: number };

function boundedPointers<Value>(values: readonly Value[], budget: PointerBudget): readonly Value[] {
  const listed = values.slice(0, Math.max(0, budget.remaining));
  budget.remaining -= listed.length;
  budget.omitted += values.length - listed.length;
  return Object.freeze(listed);
}

/**
 * Every target of the proposed configuration, and every installed target that
 * loses its last provider while its owner stays, in target order. A target
 * whose owner leaves the configuration is removed with it and not listed.
 */
export function createLocalPreviewReplacementTargetsViewModel(input: Readonly<{
  replacements: LocalPreviewReplacementPreview | null;
  readOnly: boolean;
  /** An upgraded owner can drop the entry even when the package stays. */
  hasProposedEntry(target: LocalPreviewReplacementTarget['target']): boolean;
  labelOf(ownerId: string, version: string | null): LocalPreviewViewModelNodeLabelV1;
}>): readonly LocalPreviewReplacementTargetViewModel[] {
  const preview = input.replacements;
  if (preview === null) return Object.freeze([]);
  const keys = [...preview.comparisons.keys()].sort(compareViewModelText);
  const items = keys.flatMap((key): LocalPreviewReplacementTargetViewModel[] => {
    const { before, after, contentChanged } = preview.comparisons.get(key)!;
    const shown = after ?? before!;
    if (after === undefined && !input.hasProposedEntry(shown.target)) return [];
    const budget: PointerBudget = { remaining: LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1, omitted: 0 };
    const observation = after === undefined ? null : preview.observed.get(key) ?? null;
    const restorePending = after !== undefined && preview.restores.has(key);
    const ownerKind = localPreviewViewModelRelationTargetKind(shown.target.packageId);
    return [{
      target: Object.freeze({ packageId: shown.target.packageId, entryId: shown.target.entryId }),
      ownerNodeId: localPreviewViewModelNodeId(ownerKind, shown.target.packageId),
      ownerLabel: input.labelOf(shown.target.packageId, shown.ownerVersion),
      kind: shown.kind,
      ownerVersion: shown.ownerVersion,
      status: after === undefined ? 'original' : after.status,
      change: after === undefined
        ? 'removed'
        : before === undefined ? 'added' : contentChanged || !sameDeclarations(before, after) ? 'changed' : 'preserved',
      declarations: Object.freeze(shown.declarations.map(({ packageId, version, entryId }) => Object.freeze({
        packageId,
        nodeId: localPreviewViewModelNodeId('package', packageId),
        version,
        entryId,
        label: input.labelOf(packageId, version),
      }))),
      changes: after?.status === 'merged' ? boundedPointers(after.changes, budget) : [],
      conflicts: after?.status === 'conflict' ? boundedPointers(after.conflicts, budget) : [],
      invalidPatches: after?.status === 'invalid-patch'
        ? boundedPointers(after.failures, budget).map(({ declaration, failure }) => ({
            ...declaration, reason: failure.reason, pointer: workshopEntryPatchFailurePointer(failure),
          }))
        : [],
      invalidPointers: after?.status === 'invalid-result' ? boundedPointers(after.invalidPointers, budget) : [],
      omittedPointerCount: budget.omitted,
      observation,
      restorePending,
      // A core entry restores through its own request; a package entry
      // through its package's content restore, which compares the same way.
      canRestore: !input.readOnly
        && !restorePending
        && observation === 'differs'
        && ownerKind === 'core',
    }];
  });
  if (items.length > localPreviewViewModelProfileV1.replacementTargets) {
    throw new TypeError('Replacement targets exceed the local preview profile');
  }
  return Object.freeze(items.map((item) => Object.freeze(item)));
}
