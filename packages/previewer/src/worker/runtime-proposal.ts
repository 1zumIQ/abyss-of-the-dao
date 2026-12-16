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
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { localPreviewInstallableAddedEntriesV1 } from '@daoyuan/previewer/domain/release-entries';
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
import type {
  WorkshopPreviewPackageIntent,
  WorkshopPreviewPackageIntentCoordinator,
} from './runtime-package-intents';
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

/**
 * Direction of a committed set-package-intent, matching the proposal action it
 * resolves to: clearing a never-installed addition removes the package
 * ('uninstall'), while clearing an installed pin only unlocks it and keeps the
 * install ('install'). Idempotent intents carry no direction at all.
 */
function packageIntentDirectionOf(input: Readonly<{
  intent: PackageIntentRequest['intent'];
  previousIntent: WorkshopPreviewPackageIntent | undefined;
  actual: boolean;
}>): WorkshopPreviewPackageIntentDirection {
  switch (input.intent.operation) {
    case 'add-unlocked':
    case 'pin':
      return 'install';
    case 'remove':
      return 'uninstall';
    case 'clear':
      if (input.previousIntent?.operation === 'remove') return 'install';
      if (input.previousIntent?.operation === 'pin' && input.actual) {
        return 'install';
      }
      return 'uninstall';
  }
}

/** What a set-package-intent reads, and the overlay it can commit directly. */
type WorkshopPreviewPackageIntentContext = Readonly<{
  registry: WorkshopPreviewRegistryState | null;
  snapshot: LocalSnapshotV1 | null;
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
    if (
      request.intent.operation === 'add-unlocked'
      || request.intent.operation === 'pin'
    ) {
      throw new PackageSelectionError();
    }
    const direction = packageIntentDirectionOf({
      intent: request.intent,
      previousIntent: context.packageIntents.current.get(
        request.packageId,
      ),
      actual: hasCapturedInstalledPackage(request.packageId, context),
    });
    applyUnsupportedPackageIntent(request.packageId, request.intent, context);
    return {
      kind: 'state',
      packageIntentDirection: direction,
    };
  }
  const resolved = resolvePackageIntentAction(request, context);
  // Idempotent intents change nothing and must not broadcast a direction.
  if (resolved === null) return { kind: 'state' };
  return {
    kind: 'proposal',
    action: resolved.action,
    mutation: Object.freeze({
      kind: 'intents',
      intents: Object.freeze([
        Object.freeze({ packageId: request.packageId, intent: request.intent }),
      ]),
      direction: resolved.direction,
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
  const actions: LocalPreviewPackageBatchMemberV1[] = [];
  const intents: PackageIntentMember[] = [];
  for (const member of request.intents) {
    let resolved: ReturnType<typeof resolvePackageIntentAction>;
    try {
      resolved = resolvePackageIntentAction(member, context);
    } catch (error) {
      if (error instanceof PackageSelectionError) continue;
      throw error;
    }
    if (resolved === null) continue;
    actions.push(resolved.action);
    intents.push(Object.freeze({ packageId: member.packageId, intent: member.intent }));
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
  request: PackageIntentMember,
  context: WorkshopPreviewPackageIntentContext,
): Readonly<{
  action: LocalPreviewPackageBatchMemberV1;
  direction: WorkshopPreviewPackageIntentDirection;
}> | null {
  const registry = requireWorkshopPreviewRegistry(context.registry);
  const pkg = registry.index.current.packages.find(
    (candidate) => candidate.packageId === request.packageId,
  );
  if (!pkg) throw new PackageSelectionError();
  if (pkg.availability === 'available' && (request.intent.operation === 'add-unlocked' || request.intent.operation === 'pin')) {
    const requestedVersion = request.intent.operation === 'pin' ? request.intent.version : null;
    const candidates = pkg.releases.filter(release => release.availability === 'available' && (requestedVersion === null || release.version === requestedVersion));
    if (candidates.length > 0 && candidates.every(release => registryReleaseRuntimeEntryCount(release.counts) === 0)) throw new PresetOnlyPackageSelectionError();
  }
  // The request and the pinned Index decode the same package ID.
  const packageType = workshopPackageTypeOf(pkg.packageId);
  if (packageType === undefined) throw new TypeError('Expected a decoded package ID');
  if (
    request.intent.operation === 'add-unlocked'
    && (
      pkg.availability !== 'available'
      || !pkg.releases.some(({ availability }) => availability === 'available')
    )
  ) {
    throw new PackageSelectionError();
  }
  const pinVersion = request.intent.operation === 'pin'
    ? request.intent.version
    : null;
  const pinnedRelease = pinVersion !== null && pkg.availability === 'available'
    ? pkg.releases.find((release) => (
        release.version === pinVersion
        && release.availability === 'available'
      ))
    : null;
  if (request.intent.operation === 'pin') {
    if (pkg.availability !== 'available' || !pinnedRelease) {
      throw new PackageSelectionError();
    }
  }

  const proposal = context.proposalState ?? createLocalPreviewProposalStateV1(
    context.actualState,
  );
  const previousIntent = context.packageIntents.current.get(
    request.packageId,
  );
  if (context.packageIntents.desiredMatchesCurrent(request.packageId)) {
    return null;
  }
  const direction = packageIntentDirectionOf({
    intent: request.intent,
    previousIntent,
    actual: context.actualReleases.has(request.packageId),
  });
  let action: LocalPreviewPackageBatchMemberV1;
  if (request.intent.operation === 'add-unlocked') {
    action = proposal.packages.some(({ id }) => id === request.packageId)
      ? { kind: 'unlock-package', packageId: request.packageId }
      : {
          kind: 'add-package',
          packageId: request.packageId,
          packageType,
        };
  } else if (request.intent.operation === 'pin' && pinnedRelease) {
    action = {
      kind: 'pin-package',
      selection: {
        packageId: request.packageId,
        packageType,
        version: pinnedRelease.version,
        artifactSha256: pinnedRelease.artifact.sha256,
      },
    };
  } else if (request.intent.operation === 'remove') {
    action = { kind: 'remove-package', packageId: request.packageId };
  } else if (previousIntent?.operation === 'remove') {
    action = {
      kind: 'add-package',
      packageId: request.packageId,
      packageType,
    };
  } else if (previousIntent?.operation === 'pin') {
    // A pinned package that was never actually installed leaves the
    // proposal entirely; an installed one only drops its hard pin.
    action = context.actualReleases.has(request.packageId)
      ? { kind: 'unlock-package', packageId: request.packageId }
      : { kind: 'remove-package', packageId: request.packageId };
  } else if (previousIntent?.operation === 'add-unlocked') {
    action = { kind: 'remove-package', packageId: request.packageId };
  } else {
    throw new PackageSelectionError();
  }

  return { action, direction };
}

function applyUnsupportedPackageIntent(
  packageId: string,
  intent: PackageIntentRequest['intent'],
  context: WorkshopPreviewPackageIntentContext,
): void {
  const previousIntent = context.packageIntents.current.get(packageId);
  if (intent.operation === 'remove') {
    if (!hasCapturedInstalledPackage(packageId, context)) {
      throw new PackageSelectionError();
    }
  } else if (intent.operation !== 'clear' || previousIntent === undefined) {
    throw new PackageSelectionError();
  }
  context.undo.push(Object.freeze({
    kind: 'direct-intent',
    ...context.packageIntents.captureUndo(packageId),
  }));
  context.packageIntents.commit(packageId, intent);
}

function hasCapturedInstalledPackage(
  packageId: string,
  context: Pick<WorkshopPreviewPackageIntentContext, 'actualReleases' | 'snapshot'>,
): boolean {
  return context.actualReleases.has(packageId)
    || (
      context.snapshot?.format === 'workshop-tavern-snapshot'
      && (context.snapshot.tavern?.installation?.packages.some(
        (installed) => installed.packageId === packageId,
      ) ?? false)
    );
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
  const documents = new Map(closure.releases.map((release) => (
    [localPreviewPackageContentKeyV1(release.packageId, release.version), release] as const
  )));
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
    entries: localPreviewInstallableAddedEntriesV1(document.entries).map(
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
  const targetSelections = pending.prepared.result.status === 'resolved'
    ? pending.prepared.result.packages.map(({ packageId, version }) => ({
        packageId,
        version,
      }))
    : [];
  const evidenceClosure = composeWorkshopPreviewEvidenceClosure(
    hydratedTargetEvidence,
    targetSelections,
    session,
  );
  if (pending.mutation.kind === 'intents') {
    for (const { packageId, intent } of pending.mutation.intents) {
      target.packageIntents.commit(packageId, intent);
    }
  }
  addWorkshopPreviewPhysicalPackageContent(target.packageContent, {
    snapshot: session.snapshot,
    recognition: session.recognition,
    evidenceClosure,
    installedReplacements: session.installedReplacements,
  });
  synchronizePackageContentFromProposal(target.packageContent, proposalState);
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

function synchronizePackageContentFromProposal(
  packageContent: Map<string, LocalPreviewPackageContentStateV1>,
  proposalState: LocalPreviewProposalStateV1,
): void {
  for (const pkg of proposalState.packages) {
    if (pkg.version === null) continue;
    const key = localPreviewPackageContentKeyV1(pkg.id, pkg.version);
    const content = packageContent.get(key);
    if (!content) continue;
    packageContent.set(
      key,
      synchronizeLocalPreviewPackageContentSwitchesV1(
        content,
        pkg.entries.map(({ entryId, enabled }) => ({ entryId, enabled })),
      ),
    );
  }
}

/** Applies a direct switch and returns the proposal the runtime stores. */
export function applyWorkshopPreviewDirectSwitch(
  actionId: string,
  action: LocalPreviewDirectSwitchActionV1,
  session: Readonly<{
    actualState: LocalPreviewActualStateV1 | null;
    proposalState: LocalPreviewProposalStateV1 | null;
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): LocalPreviewProposalStateV1 {
  const proposal = session.proposalState ?? createLocalPreviewProposalStateV1(
    session.actualState,
  );
  const previousEvidenceClosure = session.evidenceClosure;
  const previousPackageContent = Object.freeze([...target.packageContent]);
  const proposalState = applyLocalPreviewDirectSwitchActionV1(proposal, {
    actionId,
    action,
  });
  synchronizePackageContentFromProposal(target.packageContent, proposalState);
  target.undo.push(Object.freeze({
    kind: 'proposal',
    previousEvidenceClosure,
    previousPackageContent,
    intents: Object.freeze([]),
  }));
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
  target.packageContent.set(key, next);
  target.undo.push(Object.freeze({
    kind: 'package-content',
    key,
    previousPackageContent: current,
  }));
}
