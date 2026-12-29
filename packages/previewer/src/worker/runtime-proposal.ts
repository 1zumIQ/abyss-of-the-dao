import { cardDlcs, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { releaseSupportsCoreVersion } from '@daoyuan/previewer/domain';
import { pinnedRegistryLookupV1, releaseSelection } from '@daoyuan/previewer/domain/pinned-registry';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import type { PackageIntentCommand } from '@daoyuan/previewer/domain/package-intent';
import type { EvaluatedProposal } from '@daoyuan/previewer/domain/character-pool';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import {
  applyLocalPreviewPackageContentOperationV1,
  localPreviewPackageContentKeyV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  commitLocalPreviewProposal,
  evaluateLocalPreviewSelection,
  localPreviewProposalVisibleStateEqualV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewPackageBatchMemberV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalSnapshotV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewReleaseDefaultsResultV1,
  type PreparedLocalPreviewProposalActionV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  hydratedReleaseDocumentClosuresEquivalentV1,
  previewReleaseEntries,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import {
  analyzeLocalPreviewReplacements,
  localPreviewReplacementEffectiveDefaults,
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';

import type {
  WorkshopPreviewPackageIntentDirection,
  WorkshopPreviewSkippedIntent,
  WorkshopPreviewWorkerRequest,
} from './protocol';
import type {
  WorkshopPreviewWorkerActionCheckpoint,
  WorkshopPreviewWorkerUndo,
} from './runtime-action-checkpoint';
import {
  addWorkshopPreviewPhysicalPackageContent,
  composeWorkshopPreviewEvidenceClosure,
} from './runtime-actual-state';
import { PackageSelectionError } from './runtime-errors';
import { workshopPreviewReplacementReleases, type WorkshopPreviewReplacementSession } from './runtime-replacements';
import type { WorkshopPreviewPackageIntentCoordinator } from './runtime-package-intents';
import {
  requireWorkshopPreviewRegistry,
  type WorkshopPreviewRegistryState,
} from './runtime-registry';

type PackageIntentRequest = Extract<WorkshopPreviewWorkerRequest, {
  kind: 'set-package-intent';
}>;

type PackageIntentsRequest = Extract<WorkshopPreviewWorkerRequest, {
  kind: 'set-package-intents';
}>;

export type ProposalOutcome = Readonly<{
  kind: 'state';
  analysis?: LocalPreviewReplacementAnalysis;
  unchanged?: true;
  packageIntentDirection?: WorkshopPreviewPackageIntentDirection | null;
  /** The members of a batch it left out, with why. */
  skippedIntents?: readonly WorkshopPreviewSkippedIntent[];
}>;

export type ProposalCandidate = EvaluatedProposal & Readonly<{
  switchAction?: LocalPreviewDirectSwitchActionV1;
}>;

export type ProposalAction = Pick<PreparedLocalPreviewProposalActionV1, 'before' | 'actionId'> & Readonly<{
  // A batch commits its accepted intents together.
  mutation: Readonly<{
    kind: 'intents';
    intents: readonly PackageIntentCommand[];
    direction: WorkshopPreviewPackageIntentDirection | null;
    skipped?: readonly WorkshopPreviewSkippedIntent[];
  }> | Readonly<{ kind: 'proposal' }>;
}>;

export type PendingProposalCommit = PreparedLocalPreviewProposalActionV1 & ProposalAction & Readonly<{
  fallback?: ProposalCandidate;
}>;

/** What a set-package-intent reads, and the overlay it can commit directly. */
type WorkshopPreviewPackageIntentContext = Readonly<{
  registry: WorkshopPreviewRegistryState | null;
  binding: LocalCardManifestBindingV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  actualReleases: ReadonlyMap<string, string>;
  packageIntents: WorkshopPreviewPackageIntentCoordinator;
  undo: WorkshopPreviewWorkerUndo[];
}>;

/**
 * Either the finished outcome of a set-package-intent, or the proposal action
 * the runtime still has to execute for it.
 */
type WorkshopPreviewPackageIntentStep =
  | ProposalOutcome
  | Readonly<{
    kind: 'proposal';
    action: LocalPreviewProposalActionV1;
    mutation: PendingProposalCommit['mutation'];
  }>;

/**
 * Resolves a set-package-intent to the proposal action it stands for. An
 * unsupported card has no proposal, so its intent commits to the overlay
 * here; an idempotent intent changes nothing.
 */
export function executeWorkshopPreviewPackageIntent(
  request: PackageIntentRequest,
  context: WorkshopPreviewPackageIntentContext,
): WorkshopPreviewPackageIntentStep {
  if (context.binding?.status === 'unsupported-card') {
    const { packageId, intent } = request;
    if (intent.operation !== 'clear' && (intent.operation !== 'remove' || !context.actualReleases.has(packageId))) {
      throw new PackageSelectionError('card-unsupported');
    }
    if (context.packageIntents.matches(packageId, intent)) return { kind: 'state', unchanged: true };
    context.undo.push({ kind: 'direct-intent', ...context.packageIntents.captureUndo(packageId) });
    context.packageIntents.commit(packageId, intent);
    return { kind: 'state', packageIntentDirection: intent.operation === 'remove' ? 'uninstall' : 'install' };
  }
  const resolved = resolvePackageIntentAction(request, context);
  // Idempotent intents change nothing and must not broadcast a direction.
  if (resolved === null) return { kind: 'state', unchanged: true };
  return {
    kind: 'proposal',
    action: resolved,
    mutation: Object.freeze({
      kind: 'intents',
      intents: [request],
      direction: resolved.kind === 'remove-package' ? 'uninstall' : 'install',
    }),
  };
}

/**
 * Resolves several intents to one proposal action, so the selection is
 * solved once. An intent this reducer rejects (an unavailable, withdrawn or
 * preset-only package) is left out and named with its reason; an
 * unsupported card has no proposal to batch into.
 */
export function executeWorkshopPreviewPackageIntents(
  request: PackageIntentsRequest,
  context: WorkshopPreviewPackageIntentContext,
): WorkshopPreviewPackageIntentStep {
  if (context.binding?.status === 'unsupported-card') {
    throw new PackageSelectionError('card-unsupported');
  }
  const selected = new Set(context.proposalState?.packages.map(({ id }) => id));
  const actions: LocalPreviewPackageBatchMemberV1[] = [];
  const intents: PackageIntentCommand[] = [];
  const skipped: WorkshopPreviewSkippedIntent[] = [];
  for (const member of request.intents) {
    let resolved: ReturnType<typeof resolvePackageIntentAction>;
    try {
      resolved = resolvePackageIntentAction(member, context, selected);
    } catch (error) {
      if (!(error instanceof PackageSelectionError)) throw error;
      skipped.push({ packageId: member.packageId, reason: error.reason });
      continue;
    }
    if (resolved === null) continue;
    actions.push(resolved);
    intents.push(member);
  }
  if (actions.length === 0) return { kind: 'state', unchanged: true, skippedIntents: skipped };
  return {
    kind: 'proposal',
    action: { kind: 'package-batch', actions },
    mutation: Object.freeze({
      kind: 'intents',
      intents: Object.freeze(intents),
      direction: null,
      skipped,
    }),
  };
}

/**
 * The proposal action one intent stands for on a supported card, or null
 * when it already matches the committed intent.
 */
function resolvePackageIntentAction(
  { packageId, intent }: PackageIntentCommand,
  context: WorkshopPreviewPackageIntentContext,
  selected?: ReadonlySet<string>,
): LocalPreviewPackageBatchMemberV1 | null {
  const registry = requireWorkshopPreviewRegistry(context.registry);
  const lookup = pinnedRegistryLookupV1(registry.index.current);
  if (context.packageIntents.matches(packageId, intent)) return null;
  const core = context.proposalState?.actual?.core;
  if (context.binding?.status === 'exact'
    && cardDlcs(context.binding.coreVersion).some(dlc => dlc.packageId === packageId)) {
    if (intent.operation === 'pin') throw new PackageSelectionError('builtin-version-fixed');
    const install = intent.operation === 'clear'
      ? core?.installedBuiltinDlcs?.includes(packageId)
      : intent.operation === 'add-unlocked';
    return install ? { kind: 'add-package', packageId, packageType: 'dlc' } : { kind: 'remove-package', packageId };
  }
  const pkg = lookup.registryPackage(packageId);
  if (!pkg) throw new PackageSelectionError('package-unknown');
  if (intent.operation === 'remove') return { kind: 'remove-package', packageId };
  if (intent.operation === 'clear') {
    if (context.packageIntents.current.get(packageId)?.operation === 'remove') {
      // A withdrawn package can still be restored to the captured selection.
      return { kind: 'add-package', packageId, packageType: workshopPackageTypeOf(packageId)! };
    }
    return context.actualReleases.has(packageId)
      ? { kind: 'unlock-package', packageId }
      : { kind: 'remove-package', packageId, allowAsDependency: true };
  }
  if (pkg.availability !== 'available') throw new PackageSelectionError('package-unavailable');
  if (intent.operation === 'pin') {
    const release = lookup.release(pkg, intent.version);
    if (release?.availability !== 'available') throw new PackageSelectionError('release-unavailable');
    if (!registryReleaseRuntimeEntryCount(release.counts)) throw new PackageSelectionError('preset-only-package');
    return {
      kind: 'pin-package',
      selection: releaseSelection(pkg, release),
    };
  }
  let available = false;
  const installable = pkg.releases.some((release) => {
    if (release.availability !== 'available') return false;
    available = true;
    return registryReleaseRuntimeEntryCount(release.counts) > 0;
  });
  if (!available) throw new PackageSelectionError('package-unavailable');
  if (!installable) throw new PackageSelectionError('preset-only-package');
  // A migration skips incompatible additions before solving the remaining batch.
  const version = context.binding?.status === 'exact' ? context.binding.coreVersion : null;
  if (selected && version && !pkg.releases.some(release =>
    release.availability === 'available' && releaseSupportsCoreVersion(release, version))) throw new PackageSelectionError('core-incompatible');
  const current = selected?.has(packageId) ?? context.proposalState?.packages.some(
    ({ id }) => id === packageId,
  );
  return current ? { kind: 'unlock-package', packageId } : { kind: 'add-package', packageId, packageType: pkg.type };
}

/**
 * The selected releases' physical entries with their effective defaults: a
 * release adds only its additions (a replacement owns no entry or switch), and
 * an entry's default is its published one unless a selected patch changes it.
 * The same override map supplies the core defaults.
 */
function releaseDefaultsForClosure(
  result: Extract<PendingProposalCommit['result'], { status: 'resolved' }>,
  installedBuiltinDlcs: readonly string[] | undefined,
  closure: HydratedReleaseDocumentClosureV1,
  core: WorkshopPreviewReplacementSession['core'],
  installed: LocalPreviewReplacementAnalysis | null,
  restores: ReadonlySet<string> | undefined,
): { hydrated: LocalPreviewReleaseDefaultsResultV1; analysis?: LocalPreviewReplacementAnalysis } {
  if (closure.status !== 'complete') {
    return { hydrated: { status: 'incomplete', reason: 'resolution-incomplete' } };
  }
  const selections = result.packages;
  const selected = workshopPreviewReplacementReleases(closure, selections);
  if (!selected) throw new PackageSelectionError('release-not-loaded');
  const analysis = analyzeLocalPreviewReplacements({
    core,
    installedBuiltinDlcs, resolvedOrder: result.loadOrder,
    releases: selected, closure, installed, restores,
  });
  const effective = localPreviewReplacementEffectiveDefaults(analysis);
  const releases = selections.map((selection, index) => ({
    ...selection,
    entries: previewReleaseEntries(selected[index]!.document).installable.map(
      ([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        defaultEnabled: effective.get(localPreviewReplacementTargetKey({
          packageId: selection.packageId,
          entryId,
        })) ?? entry.defaultEnabled,
      }),
    ),
  }));
  return { hydrated: { status: 'complete', releases, defaults: effective }, analysis };
}

export function evaluateProposal(
  prepared: PendingProposalCommit,
  closure: HydratedReleaseDocumentClosureV1 | null,
  core: WorkshopPreviewReplacementSession['core'],
  installed: LocalPreviewReplacementAnalysis | null,
  restores?: ReadonlySet<string>,
): ProposalCandidate {
  const evaluated = closure && prepared.result.status === 'resolved'
    ? releaseDefaultsForClosure(prepared.result, prepared.direct.core?.installedBuiltinDlcs, closure, core, installed, restores)
    : null;
  return {
    snapshot: evaluateLocalPreviewSelection(prepared, evaluated?.hydrated ?? null),
    analysis: evaluated?.analysis, closure, core,
  };
}

/** The plan that stays usable, naming why the automatic draw-list change is not in it. */
export function withPoolFallback(
  candidate: ProposalCandidate,
  poolFallback: NonNullable<LocalPreviewProposalSnapshotV1['poolFallback']>,
): ProposalCandidate {
  return { ...candidate, snapshot: { ...candidate.snapshot, poolFallback } };
}

/** Commit exactly one chosen result. Switches without a package change keep their small undo record. */
export function commitWorkshopPreviewProposalAction(
  { before, actionId, mutation }: ProposalAction,
  candidate: ProposalCandidate,
  previous: WorkshopPreviewWorkerActionCheckpoint,
  target: Pick<WorkshopPreviewPackageIntentContext, 'packageIntents' | 'undo'> & {
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
  },
) {
  const { snapshot, switchAction } = candidate;
  if (switchAction) {
    const owner = 'owner' in switchAction ? switchAction.owner : 'target' in switchAction ? switchAction.target : null;
    const pkg = owner?.kind === 'package' ? snapshot.packages.find(({ id }) => id === owner.id) : undefined;
    target.undo.push({ kind: 'switch', previous: pkg ? synchronizePackageContent(target.packageContent, pkg) : null });
    return { proposalState: commitLocalPreviewProposal(before, actionId, snapshot), evidenceClosure: previous.evidenceClosure };
  }

  const evidenceClosure = composeWorkshopPreviewEvidenceClosure(candidate.closure, previous);
  const changed = mutation.kind === 'intents' || !localPreviewProposalVisibleStateEqualV1(before, snapshot)
    || !hydratedReleaseDocumentClosuresEquivalentV1(evidenceClosure, previous.evidenceClosure);
  if (changed) {
    const intents = mutation.kind === 'intents' ? mutation.intents : [];
    target.undo.push({
      kind: 'proposal',
      previousEvidenceClosure: previous.evidenceClosure,
      previousCore: previous.replacements.core,
      previousPackageContent: previous.packageContent,
      intents: intents.map(({ packageId }) => target.packageIntents.captureUndo(packageId)),
    });
    for (const { packageId, intent } of intents) target.packageIntents.commit(packageId, intent);
    addWorkshopPreviewPhysicalPackageContent(target.packageContent, {
      snapshot: previous.snapshot, recognition: previous.recognition, evidenceClosure,
      installedReplacements: previous.replacements.installed,
    });
    for (const pkg of snapshot.packages) synchronizePackageContent(target.packageContent, pkg);
  }
  return { proposalState: commitLocalPreviewProposal(before, actionId, snapshot, changed), evidenceClosure };
}

function synchronizePackageContent(
  packageContent: Map<string, LocalPreviewPackageContentStateV1>,
  pkg: LocalPreviewProposalStateV1['packages'][number],
): readonly [string, LocalPreviewPackageContentStateV1] | null {
  if (pkg.version === null) return null;
  const key = localPreviewPackageContentKeyV1(pkg.id, pkg.version);
  const previous = packageContent.get(key);
  if (!previous) return null;
  const next = synchronizeLocalPreviewPackageContentSwitchesV1(previous, pkg.entries);
  if (next === previous) return null;
  packageContent.set(key, next);
  return [key, previous];
}

export function applyWorkshopPreviewPackageContent(
  packageId: string,
  version: string,
  operation: LocalPreviewPackageContentOperationV1,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): void {
  const key = localPreviewPackageContentKeyV1(packageId, version);
  const current = target.packageContent.get(key);
  if (!current) throw new PackageSelectionError('content-not-loaded');
  const next = applyLocalPreviewPackageContentOperationV1(current, operation);
  if (next === current) return;
  target.packageContent.set(key, next);
  target.undo.push(Object.freeze({
    kind: 'package-content',
    key,
    previousPackageContent: current,
  }));
}
