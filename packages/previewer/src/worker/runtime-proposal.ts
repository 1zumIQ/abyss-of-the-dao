import { pinnedRegistryLookupV1 } from '@daoyuan/previewer/domain/pinned-registry';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { DAOYUAN_CORE_ID } from '@daoyuan/domain/entry-patch';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import type { LocalPreviewActualStateV1 } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  applyLocalPreviewPackageContentOperationV1,
  localPreviewPackageContentKeyV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  type LocalPreviewPackageContentOperationV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  applyLocalPreviewDirectSwitchActionV1,
  commitPreparedLocalPreviewProposalActionV1,
  createLocalPreviewProposalStateV1,
  discardLastLocalPreviewProposalUndoFrameV1,
  localPreviewProposalVisibleStateEqualV1,
  type LocalPreviewDirectSwitchActionV1,
  type LocalPreviewPackageBatchMemberV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewReleaseDefaultsResultV1,
  type LocalPreviewResolvedPackageSelectionV1,
  type PreparedLocalPreviewProposalActionV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  hydratedReleaseDocumentClosuresEquivalentV1,
  hydratedReleaseLookup,
  previewReleaseEntries,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import {
  analyzeLocalPreviewReplacements,
  localPreviewReplacementEffectiveDefaults,
  localPreviewReplacementTargetKey,
  type LocalPreviewCoreReplacementSource,
  type LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';

import type {
  WorkshopPreviewPackageIntentDirection,
  WorkshopPreviewWorkerRequest,
} from './protocol';
import type {
  WorkshopPreviewProposalUndo,
  WorkshopPreviewWorkerUndo,
} from './runtime-action-checkpoint';
import {
  addWorkshopPreviewPhysicalPackageContent,
  composeWorkshopPreviewEvidenceClosure,
} from './runtime-actual-state';
import {
  PackageSelectionError,
  PresetOnlyPackageSelectionError,
} from './runtime-errors';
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

type PackageIntentMember = Readonly<{
  packageId: string;
  intent: PackageIntentRequest['intent'];
}>;

export type PendingProposalCommit = Readonly<{
  prepared: PreparedLocalPreviewProposalActionV1;
  // A batch commits several intents at once and reports no single direction.
  mutation: Readonly<{
    kind: 'intents';
    intents: readonly PackageIntentMember[];
    direction: WorkshopPreviewPackageIntentDirection | null;
  }> | Readonly<{ kind: 'proposal' }>;
  undo: WorkshopPreviewProposalUndo;
}>;

/** What a set-package-intent reads, and the overlay it can commit directly. */
type WorkshopPreviewPackageIntentContext = Readonly<{
  registry: WorkshopPreviewRegistryState | null;
  binding: LocalCardManifestBindingV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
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
  | Readonly<{
    kind: 'state';
    packageIntentDirection?: WorkshopPreviewPackageIntentDirection;
  }>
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
      throw new PackageSelectionError();
    }
    if (context.packageIntents.matches(packageId, intent)) return { kind: 'state' };
    context.undo.push({ kind: 'direct-intent', ...context.packageIntents.captureUndo(packageId) });
    context.packageIntents.commit(packageId, intent);
    return { kind: 'state', packageIntentDirection: intent.operation === 'remove' ? 'uninstall' : 'install' };
  }
  const resolved = resolvePackageIntentAction(request, context);
  // Idempotent intents change nothing and must not broadcast a direction.
  if (resolved === null) return { kind: 'state' };
  return {
    kind: 'proposal',
    action: resolved,
    mutation: Object.freeze({
      kind: 'intents',
      intents: Object.freeze([
        Object.freeze({ packageId: request.packageId, intent: request.intent }),
      ]),
      direction: resolved.kind === 'remove-package' ? 'uninstall' : 'install',
    }),
  };
}

/**
 * Resolves several intents to one proposal action, so the selection is
 * solved once. An intent this reducer rejects (an unavailable, withdrawn or
 * preset-only package) is left out and stays visible as unchanged; an
 * unsupported card has no proposal to batch into.
 */
export function executeWorkshopPreviewPackageIntents(
  request: PackageIntentsRequest,
  context: WorkshopPreviewPackageIntentContext,
): WorkshopPreviewPackageIntentStep {
  if (context.binding?.status === 'unsupported-card') {
    throw new PackageSelectionError();
  }
  const selected = new Set((context.proposalState ?? context.actualState)?.packages.map(({ id }) => id));
  const actions: LocalPreviewPackageBatchMemberV1[] = [];
  const intents: PackageIntentMember[] = [];
  for (const member of request.intents) {
    let resolved: ReturnType<typeof resolvePackageIntentAction>;
    try {
      resolved = resolvePackageIntentAction(member, context, selected);
    } catch (error) {
      if (error instanceof PackageSelectionError) continue;
      throw error;
    }
    if (resolved === null) continue;
    actions.push(resolved);
    intents.push(member);
  }
  if (actions.length === 0) return { kind: 'state' };
  return {
    kind: 'proposal',
    action: { kind: 'package-batch', actions },
    mutation: Object.freeze({
      kind: 'intents',
      intents: Object.freeze(intents),
      direction: null,
    }),
  };
}

/**
 * The proposal action one intent stands for on a supported card, or null
 * when it already matches the committed intent.
 */
function resolvePackageIntentAction(
  { packageId, intent }: PackageIntentMember,
  context: WorkshopPreviewPackageIntentContext,
  selected?: ReadonlySet<string>,
): LocalPreviewPackageBatchMemberV1 | null {
  const registry = requireWorkshopPreviewRegistry(context.registry);
  const lookup = pinnedRegistryLookupV1(registry.index.current);
  const pkg = lookup.registryPackage(packageId);
  if (!pkg) throw new PackageSelectionError();
  if (context.packageIntents.matches(packageId, intent)) return null;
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
  if (pkg.availability !== 'available') throw new PackageSelectionError();
  if (intent.operation === 'pin') {
    const release = lookup.release(pkg, intent.version);
    if (release?.availability !== 'available') throw new PackageSelectionError();
    if (!registryReleaseRuntimeEntryCount(release.counts)) throw new PresetOnlyPackageSelectionError();
    return {
      kind: 'pin-package',
      selection: { packageId, packageType: pkg.type, version: release.version, artifactSha256: release.artifact.sha256 },
    };
  }
  let available = false;
  const installable = pkg.releases.some((release) => {
    if (release.availability !== 'available') return false;
    available = true;
    return registryReleaseRuntimeEntryCount(release.counts) > 0;
  });
  if (!available) throw new PackageSelectionError();
  if (!installable) throw new PresetOnlyPackageSelectionError();
  const current = selected?.has(packageId) ?? (context.proposalState ?? context.actualState)?.packages.some(
    ({ id }) => id === packageId,
  );
  return current ? { kind: 'unlock-package', packageId } : { kind: 'add-package', packageId, packageType: pkg.type };
}

/** Captures what undoing a prepared proposal action restores. */
export function createWorkshopPreviewPendingProposalCommit(
  prepared: PreparedLocalPreviewProposalActionV1,
  mutation: PendingProposalCommit['mutation'],
  session: Readonly<{
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
    packageIntents: WorkshopPreviewPackageIntentCoordinator;
  }>,
): PendingProposalCommit {
  const intents = mutation.kind === 'intents'
    ? Object.freeze(mutation.intents.map(({ packageId }) => (
        session.packageIntents.captureUndo(packageId)
      )))
    : Object.freeze([]);
  return Object.freeze({
    prepared,
    mutation,
    undo: Object.freeze({
      kind: 'proposal' as const,
      previousEvidenceClosure: session.evidenceClosure,
      previousPackageContent: Object.freeze([...session.packageContent]),
      intents,
    }),
  });
}

/**
 * The selected releases' physical entries with their effective defaults: a
 * release adds only its additions (a replacement owns no entry or switch), and
 * an entry's default is its published one unless a selected patch changes it.
 * Built-in entries whose default a selected patch changes are listed apart.
 */
function releaseDefaultsForClosure(
  selections: readonly LocalPreviewResolvedPackageSelectionV1[],
  closure: HydratedReleaseDocumentClosureV1,
  core: LocalPreviewCoreReplacementSource | null,
): { defaults: LocalPreviewReleaseDefaultsResultV1; analysis?: LocalPreviewReplacementAnalysis } {
  if (closure.status !== 'complete') {
    return { defaults: { status: 'incomplete', releases: [], reason: 'resolution-incomplete' } };
  }
  const documents = hydratedReleaseLookup(closure);
  const selected = selections.map((selection) => {
    const release = documents.get(localPreviewPackageContentKeyV1(
      selection.packageId,
      selection.version,
    ));
    if (!release) throw new PackageSelectionError();
    return { selection, document: release.document };
  });
  const analysis = analyzeLocalPreviewReplacements({
    core,
    resolvedOrder: [...(core ? [DAOYUAN_CORE_ID] : []), ...selections.map(({ packageId }) => packageId)],
    releases: selected.map(({ selection, document }) => ({
      packageId: selection.packageId,
      version: selection.version,
      document,
    })),
  });
  const effective = localPreviewReplacementEffectiveDefaults(analysis);
  const releases = selected.map(({ selection, document }) => ({
    packageId: selection.packageId,
    packageType: selection.packageType,
    version: selection.version,
    artifactSha256: selection.artifactSha256,
    entries: previewReleaseEntries(document).installable.map(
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
  const coreDefaults = (core?.entries ?? []).flatMap(({ entryId }) => {
    const defaultEnabled = effective.get(localPreviewReplacementTargetKey({
      packageId: DAOYUAN_CORE_ID,
      entryId,
    }));
    return defaultEnabled === undefined ? [] : [{ entryId, defaultEnabled }];
  });
  return { defaults: { status: 'complete', releases, coreDefaults }, analysis };
}

/**
 * Commits a prepared proposal action with its hydrated target evidence.
 * Returns the proposal and evidence closure the runtime stores; the package
 * content, intent overlay and undo stack are updated in place.
 */
export function commitWorkshopPreviewProposalAction(
  pending: PendingProposalCommit,
  hydratedTargetEvidence: HydratedReleaseDocumentClosureV1 | null,
  session: Readonly<{
    snapshot: LocalSnapshotV1 | null;
    recognition: InstalledPackageRecognitionV1 | null;
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    actualReleases: ReadonlyMap<string, string>;
    core: LocalPreviewCoreReplacementSource | null;
    installedReplacements: LocalPreviewReplacementAnalysis | null;
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    packageIntents: WorkshopPreviewPackageIntentCoordinator;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): Readonly<{
  proposalState: LocalPreviewProposalStateV1;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  analysis?: LocalPreviewReplacementAnalysis;
}> {
  const releaseDefaults = pending.prepared.result.status === 'resolved'
    ? hydratedTargetEvidence === null
      ? null
      : releaseDefaultsForClosure(
          pending.prepared.result.packages,
          hydratedTargetEvidence,
          session.core,
        )
    : null;
  let proposalState = commitPreparedLocalPreviewProposalActionV1(
    pending.prepared,
    releaseDefaults?.defaults ?? null,
  );
  const evidenceClosure = composeWorkshopPreviewEvidenceClosure(
    hydratedTargetEvidence,
    pending.prepared.result.packages,
    session,
  );
  if (pending.mutation.kind === 'intents') {
    for (const { packageId, intent } of pending.mutation.intents) target.packageIntents.commit(packageId, intent);
  }
  addWorkshopPreviewPhysicalPackageContent(target.packageContent, {
    snapshot: session.snapshot,
    recognition: session.recognition,
    evidenceClosure,
    installedReplacements: session.installedReplacements,
  });
  for (const pkg of proposalState.packages) synchronizePackageContent(target.packageContent, pkg);
  // Undo stacks record only commits that changed visible state: a
  // deterministic re-solve (e.g. repair reproducing the same result from
  // unchanged inputs) is not recorded, so idle clicks cannot pollute the
  // undo count. The domain frame is discarded in lockstep with skipping the
  // Worker frame so both stacks stay aligned.
  if (localPreviewProposalVisibleStateEqualV1(
    pending.prepared.before,
    proposalState,
  ) && hydratedReleaseDocumentClosuresEquivalentV1(
    evidenceClosure,
    pending.undo.previousEvidenceClosure,
  )) {
    proposalState = discardLastLocalPreviewProposalUndoFrameV1(
      proposalState,
    );
  } else {
    target.undo.push(pending.undo);
  }
  return { proposalState, evidenceClosure, analysis: releaseDefaults?.analysis };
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

/** Applies a direct switch and returns the proposal the runtime stores. */
export function applyWorkshopPreviewDirectSwitch(
  actionId: string,
  action: LocalPreviewDirectSwitchActionV1,
  session: Readonly<{
    actualState: LocalPreviewActualStateV1 | null;
    proposalState: LocalPreviewProposalStateV1 | null;
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): LocalPreviewProposalStateV1 {
  const proposal = session.proposalState ?? createLocalPreviewProposalStateV1(
    session.actualState,
  );
  const proposalState = applyLocalPreviewDirectSwitchActionV1(proposal, {
    actionId,
    action,
  });
  const owner = 'owner' in action ? action.owner : 'target' in action ? action.target : null;
  const pkg = owner?.kind === 'package' ? proposalState.packages.find(({ id }) => id === owner.id) : undefined;
  target.undo.push({
    kind: 'switch',
    previous: pkg ? synchronizePackageContent(target.packageContent, pkg) : null,
  });
  return proposalState;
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
  if (!current) throw new PackageSelectionError();
  const next = applyLocalPreviewPackageContentOperationV1(current, operation);
  if (next === current) return;
  target.packageContent.set(key, next);
  target.undo.push(Object.freeze({
    kind: 'package-content',
    key,
    previousPackageContent: current,
  }));
}
