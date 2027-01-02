import { replacementOwnerChanged, retainedBuiltinReplacement } from '@daoyuan/domain/tavern/installation';
import { declaresInjection, isCardOwner } from '@daoyuan/content/workshop-identity';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import type { WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import { isWorkshopReplacementEntry, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  createWorkshopEntryPatchBinder,
  replacementTargetsToRestore, workshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { startWorkshopReplacementDigest } from '@daoyuan/domain/tavern/replacement-content';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { createLocalPreviewCoreReplacementSource } from '@daoyuan/previewer/domain/core-originals';
import { cardEntryOwner } from '@daoyuan/domain/card-manifest';
import { capturedInstallationIndex } from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import { hydratedReleaseLookup, previewReleaseEntries, type ExactPackageReleaseSelectionV1, type HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import type { InstalledContentObservation } from '@daoyuan/previewer/domain/installed-content';
import {
  analyzeLocalPreviewReplacements,
  blockingReplacementTarget,
  canRestoreLocalPreviewTarget,
  compareLocalPreviewReplacements,
  EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  localPreviewReplacementOriginal,
  mergeLocalPreviewTarget,
  localPreviewReplacementTargetKey,
  type LocalPreviewCoreReplacementSource,
  type LocalPreviewReplacementAnalysis,
  type LocalPreviewReplacementPreview,
  type LocalPreviewReplacementTarget,
  type LocalPreviewReplacementRelease,
} from '@daoyuan/previewer/domain/replacements';

/**
 * The Worker's replacement state: the card as owner of built-in targets, the
 * installed analysis, and the targets the player asked to restore, by key.
 */
export type WorkshopPreviewReplacementSession = Readonly<{
  core: ReturnType<typeof createLocalPreviewCoreReplacementSource>;
  installed: LocalPreviewReplacementAnalysis | null;
  restores: ReadonlySet<string>;
}>;

export const EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION: WorkshopPreviewReplacementSession = Object.freeze({
  core: null,
  installed: null,
  restores: Object.freeze(new Set<string>()),
});

type CapturedInstallation = NonNullable<NonNullable<LocalSnapshotV1['tavern']>['installation']>;

export function historicalPackageReleases(item: LocalPreviewReplacementTarget) {
  const { packageId } = item.target;
  return item.status === 'merged' && !isCardOwner(packageId) && item.rebasedFrom
    ? item.rebasedFrom.map(version => ({ packageId, version })) : [];
}

/** The replacement records of a captured Installation Ledger. */
export type WorkshopPreviewLedgerReplacement = CapturedInstallation['replacements'][number];

/**
 * The exact verified releases of a selection, or null when any of their
 * signed ReleaseDocuments has not been hydrated: an analysis never guesses a
 * release it cannot read.
 */
export function workshopPreviewReplacementReleases(
  closure: HydratedReleaseDocumentClosureV1 | null,
  selections: readonly (ExactPackageReleaseSelectionV1 | Pick<LocalPreviewProposalStateV1['packages'][number], 'id' | 'version'>)[],
): readonly LocalPreviewReplacementRelease[] | null {
  const documents = hydratedReleaseLookup(closure);
  const releases: LocalPreviewReplacementRelease[] = [];
  for (const selected of selections) {
    const packageId = 'packageId' in selected ? selected.packageId : selected.id;
    const { version } = selected;
    if (version === null) return null;
    const hydrated = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    if (hydrated === undefined) return null;
    releases.push(hydrated);
  }
  return Object.freeze(releases);
}

/** The replacements a captured Installation Ledger records; an ordinary card file records none. */
export function workshopPreviewLedgerReplacements(
  snapshot: LocalSnapshotV1 | null,
): readonly WorkshopPreviewLedgerReplacement[] {
  return snapshot?.tavern?.installation?.replacements ?? [];
}

/**
 * A renamed card has no current core source in the preview Worker. Its
 * recorded card-owned replacements from built-in DLCs are retained by the
 * Tavern runtime during package-only removal, so they must not be planned as
 * restorations here. Third-party patches to the same core targets remain in
 * the source and still block when their original is unavailable.
 */
function workshopPreviewRemovalSource(
  snapshot: LocalSnapshotV1 | null,
  removing: boolean | undefined,
): readonly WorkshopPreviewLedgerReplacement[] {
  const source = workshopPreviewLedgerReplacements(snapshot);
  const recorded = snapshot?.tavern?.installation?.installedBuiltinDlcs;
  if (!removing || !recorded) return source;
  return source.filter(record => !retainedBuiltinReplacement(record, recorded));
}

/**
 * The installed configuration's replacements. Only the captured Ledger proves
 * that a provider is installed, so a capture that records none has none, and
 * content that happens to match a patched body never counts. Each recorded
 * target keeps the owner version the Ledger records its content was computed
 * from, which differs from the current card's after the card was replaced.
 * A missing document invalidates only targets that actually need it.
 */
export function bindInstalledReplacements(
  snapshot: LocalSnapshotV1 | null, closure: HydratedReleaseDocumentClosureV1 | null,
) {
  const installation = snapshot?.tavern?.installation;
  if (!installation?.replacements.length) return;
  if (!closure && installation.packages.length) return null;
  const documents = hydratedReleaseLookup(closure);
  const owners = new Map<string, LocalPreviewReplacementRelease>();
  for (const { packageId, version } of installation.packages) {
    const release = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    // Yanked documents can prove removal, but cannot supply a provider or target body.
    if (release && release.availability !== 'yanked') owners.set(packageId, release);
  }
  const bind = createWorkshopEntryPatchBinder(installation.installedBuiltinDlcs, id => {
    const provider = owners.get(id);
    return provider && {
      version: provider.version, entries: workshopEntriesById(previewReleaseEntries(provider.document).replacements),
    };
  }, version => workshopEntriesById(injectionReplacements(version)));
  const groups = [];
  const unavailable: LocalPreviewReplacementTarget[] = [];
  for (const record of installation.replacements) {
    const { target, kind, ownerVersion, declarations } = record;
    const bound = bind(record);
    if (bound.patches) groups.push({ target, kind, ownerVersion, declarations: bound.patches });
    else unavailable.push({ target, kind, ownerVersion, declarations, status: 'original-unavailable', content: null });
  }
  return { owners, groups, unavailable };
}

export function workshopPreviewInstalledReplacements(input: Readonly<{
  snapshot: LocalSnapshotV1 | null;
  core: LocalPreviewCoreReplacementSource | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
}>, bound = bindInstalledReplacements(input.snapshot, input.closure)): LocalPreviewReplacementAnalysis | null {
  if (bound === undefined) return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;
  if (!bound) return null;
  const { owners, groups } = bound;
  const targets = [...bound.unavailable];
  for (const group of groups) {
    const { target, kind } = group;
    const ownerKind = isCardOwner(target.packageId)
      ? input.core?.definitions.get(target.entryId)?.kind
      : owners.get(target.packageId)?.document.entries[target.entryId]?.type;
    if (ownerKind !== kind) {
      targets.push({ ...group, declarations: group.declarations.map(workshopEntryPatchDeclarationRef),
        status: 'original-unavailable', content: null });
      continue;
    }
    targets.push(mergeLocalPreviewTarget(group, input.core, owners, input.closure));
  }
  return deepFreezeLocalPreviewValue({ targets, issues: [] });
}

/**
 * How each proposed target's captured content compares with what the current
 * installation expects of it, on controlled content only. `modified` is a
 * local edit that changing its patches or a restore discards; a target the
 * proposal newly patches still holds its expected original or already holds
 * the patched content, so it never reads as edited. A package-owned target is read through its package body
 * workspace, which judges observed content against the installed expected
 * content. A recorded target whose owner version changes (the card was
 * replaced or its owner package changes version) is `owner-changed`: the
 * host rewrites it from the new original, so no local edit is compared.
 */
export function workshopPreviewReplacementObservations(input: Readonly<{
  snapshot: LocalSnapshotV1 | null;
  core: WorkshopPreviewReplacementSession['core'];
  installed: LocalPreviewReplacementAnalysis | null;
  comparisons: LocalPreviewReplacementPreview['comparisons'];
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
}>): ReadonlyMap<string, InstalledContentObservation> {
  const observed = new Map<string, InstalledContentObservation>();
  if (!input.comparisons.size) return observed;
  const installation = input.snapshot && capturedInstallationIndex(input.snapshot);
  for (const [key, { before, after: target }] of input.comparisons) {
    if (!target) continue;
    const physicalId = isCardOwner(target.target.packageId) ? target.target.entryId : undefined;
    const recordedOwnerVersion = installation?.replacementOwnerVersions.get(key);
    let observation: InstalledContentObservation = 'unverified';
    if (replacementOwnerChanged(recordedOwnerVersion, target.ownerVersion)) {
      observation = 'owner-changed';
    } else if (physicalId && input.core && input.installed) {
      const comparison = !before ? input.core.observe(physicalId)
        : before.content === null ? null : input.core.observe(physicalId, before);
      // An unrecorded target that already holds the planned content loses nothing when it is recorded.
      const planned = !before && comparison === 'modified' && target.content !== null
        && input.core.compare(physicalId, target.content) === 'exact';
      observation = planned ? 'exact' : comparison ?? 'unverified';
    } else if (installation?.packages.get(target.target.packageId)?.installed.version === target.ownerVersion) {
      const content = input.packageContent.get(localPreviewPackageContentKeyV1(
        target.target.packageId,
        target.ownerVersion,
      ));
      const entry = content && workshopEntriesById(content.entries).get(target.target.entryId);
      observation = entry?.actual.contentStatus ?? 'unverified';
    }
    observed.set(key, observation);
  }
  return observed;
}

/**
 * The built-in targets no installed or proposed patch writes whose local edit
 * a restore can replace. An entry of a built-in DLC counts only while the
 * proposal keeps that DLC.
 */
function restorableOriginals(
  core: WorkshopPreviewReplacementSession['core'],
  proposal: LocalPreviewProposalStateV1 | null,
  comparisons: LocalPreviewReplacementPreview['comparisons'],
): ReadonlyMap<string, WorkshopEntryPatchTarget> {
  const restorable = new Map<string, WorkshopEntryPatchTarget>();
  if (!core || !proposal?.core) return restorable;
  for (const entryId of core.modifiedEntries()) {
    const target = { packageId: cardEntryOwner(core, entryId), entryId };
    const key = localPreviewReplacementTargetKey(target);
    if (comparisons.has(key)) continue;
    if (target.packageId === DAOYUAN_CORE_ID || proposal.core.installedBuiltinDlcs?.includes(target.packageId)) {
      restorable.set(key, target);
    }
  }
  return restorable;
}

/**
 * The recorded injection targets that hold the card's verified original
 * again, as a reimport of the same version leaves them. An ordinary save
 * keeps that content like any local edit, so only a restore patches it again.
 */
function resetInjectionTargets(
  core: WorkshopPreviewReplacementSession['core'],
  comparisons: LocalPreviewReplacementPreview['comparisons'],
  observed: LocalPreviewReplacementPreview['observed'],
): ReadonlyMap<string, WorkshopEntryPatchTarget> {
  return new Map([...comparisons].flatMap(([key, { before, after }]) => {
    if (!core || !before || !after || observed.get(key) !== 'modified'
      || !declaresInjection(before.declarations) || !declaresInjection(after.declarations)) return [];
    const original = core.original(after.target.entryId);
    return original !== null && core.compare(after.target.entryId, original) === 'exact' ? [[key, after.target] as const] : [];
  }));
}

type HashedReplacement = Pick<LocalPreviewReplacementTarget, 'target' | 'kind' | 'declarations'>
  & Readonly<Pick<WorkshopTavernApplyPlan['target']['replacements'][number], 'contentSha256'>>
  & Readonly<{ write?: 'restore' }>;

type ReplacementPlan =
  | Readonly<{ status: 'planned'; replacements: readonly HashedReplacement[] }>
  | Readonly<{ status: 'blocked'; target: WorkshopEntryPatchTarget }>;

const emptyPlan: ReplacementPlan = Object.freeze({ status: 'planned', replacements: Object.freeze([]) });

/** The plan only retains hashes. Bodies stay in the analysis or in the verified owner. */
export async function planWorkshopPreviewReplacements(input: Readonly<{
  core: LocalPreviewCoreReplacementSource | null;
  source: readonly WorkshopPreviewLedgerReplacement[];
  releases: readonly LocalPreviewReplacementRelease[] | null;
  analysis: LocalPreviewReplacementAnalysis | null;
  /** Unpatched built-in targets the player asked to restore. */
  restored?: readonly WorkshopEntryPatchTarget[];
}>): Promise<ReplacementPlan> {
  const { source, releases, analysis } = input;
  if (!analysis || !releases) {
    return source.length ? { status: 'blocked', target: source[0]!.target } : emptyPlan;
  }
  const blocker = blockingReplacementTarget(analysis);
  if (blocker) return { status: 'blocked', target: blocker };
  const pending: (Omit<HashedReplacement, 'contentSha256'> & { content: unknown })[] = [...analysis.targets];
  if (source.length) {
    const owners = new Map(releases.map(release => [release.packageId, release]));
    const restores = replacementTargetsToRestore(source, pending, target => {
      const entry = owners.get(target.packageId)?.document.entries[target.entryId];
      return entry !== undefined && !isWorkshopReplacementEntry(entry);
    });
    for (const { target, kind } of restores) {
      const content = localPreviewReplacementOriginal({ core: input.core, owners, target });
      if (content === null) return { status: 'blocked', target };
      pending.push({ target, kind, declarations: [], content });
    }
  }
  // A historical injection effect has no recorded provider to remove. When
  // the target no longer selects injection, restore each affected slot once.
  const injectionSelected = analysis.targets.some(({ declarations }) => declaresInjection(declarations));
  const historical = injectionSelected ? [] : input.core?.historicalInjections?.() ?? [];
  const originals = [
    ...historical.map(entryId => ({ packageId: DAOYUAN_CORE_ID, entryId })),
    ...input.restored ?? [],
  ];
  if (originals.length) {
    const pendingKeys = new Set(pending.map(({ target }) => localPreviewReplacementTargetKey(target)));
    for (const target of originals) {
      if (pendingKeys.has(localPreviewReplacementTargetKey(target))) continue;
      const content = input.core!.original(target.entryId);
      const kind = input.core!.definitions.get(target.entryId)?.kind;
      if (content === null || !kind) return { status: 'blocked', target };
      pending.push({ target, kind, declarations: [], write: 'restore', content });
    }
  }
  if (!pending.length) return emptyPlan;

  // Overlap small digests. A large body ends the batch immediately, so
  // at most one such buffer overlaps up to 256 KiB of preceding inputs.
  const replacements: HashedReplacement[] = [];
  for (let index = 0; index < pending.length;) {
    const first = index;
    const hashes: Promise<string>[] = [];
    let bytes = 0;
    while (index < pending.length && hashes.length < 4 && bytes < 256 * 1024) {
      const digest = startWorkshopReplacementDigest(pending[index++]!);
      hashes.push(digest.sha256);
      bytes += digest.byteLength;
    }
    const results = await Promise.all(hashes);
    results.forEach((contentSha256, i) => {
      const { target, kind, declarations, write } = pending[first + i]!;
      replacements.push({ target, kind, declarations, contentSha256, ...(write ? { write } : {}) });
    });
  }
  // The plan hash uses UTF-16 target order, including restorations and non-ASCII built-ins.
  replacements.sort((a, b) =>
    compareUtf16CodeUnits(localPreviewReplacementTargetKey(a.target), localPreviewReplacementTargetKey(b.target)));
  return deepFreezeLocalPreviewValue({ status: 'planned' as const, replacements });
}

export type WorkshopPreviewReplacementView = LocalPreviewReplacementPreview & Readonly<{
  plan: ReplacementPlan;
  /** Injection targets a reimport reset, whether or not the player asked to restore them. */
  resets: ReturnType<typeof resetInjectionTargets>;
}>;

type ReplacementInputs = Readonly<{
  snapshot: LocalSnapshotV1 | null;
  binding: LocalCardManifestBindingV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  replacements: WorkshopPreviewReplacementSession;
}>;

/** The captured bodies, verified releases and hashes are independent of switch edits and restore intent. */
export async function refreshWorkshopPreviewReplacementView(input: ReplacementInputs & Readonly<{
  proposal: LocalPreviewProposalStateV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: ReadonlyMap<string, Readonly<{ operation: string }>>;
  proposed?: LocalPreviewReplacementAnalysis;
  previous?: ReplacementInputs & Readonly<{
    proposalState: LocalPreviewProposalStateV1 | null;
    replacementView: WorkshopPreviewReplacementView | null;
  }>;
}>): Promise<WorkshopPreviewReplacementView> {
  const { core, installed, restores } = input.replacements;
  const { previous, proposal, snapshot, binding, evidenceClosure } = input;
  const effectiveRestores = (
    view: Pick<LocalPreviewReplacementPreview, 'observed' | 'restorable'>,
    plan: ReplacementPlan,
  ) => {
    const keys = new Set([...restores].filter(key => canRestoreLocalPreviewTarget(view, key)));
    // Historical injection effects are physical restores without a recorded provider to compare.
    if (plan.status === 'planned') {
      for (const item of plan.replacements) {
        if (item.write === 'restore') keys.add(localPreviewReplacementTargetKey(item.target));
      }
    }
    return keys;
  };
  const before = previous?.proposalState?.packages;
  if (binding?.status === 'exact' && previous?.binding === binding
    && previous.snapshot === snapshot && previous.evidenceClosure === evidenceClosure
    && previous.replacements.core === core && previous.replacements.installed === installed
    && previous.proposalState?.core?.installedBuiltinDlcs === proposal?.core?.installedBuiltinDlcs
    && !input.proposed && proposal && before?.length === proposal.packages.length
    && before.every(({ id, version }, i) => id === proposal.packages[i]!.id && version === proposal.packages[i]!.version)
    && previous.replacementView) {
    const view = previous.replacementView;
    if (previous.replacements.restores === restores) return view;
    // Restoring a slot, controller or directory changes the effective injection,
    // and an unpatched entry enters the plan only while its restore is asked for.
    const affectsPlan = (from: ReadonlySet<string>, to: ReadonlySet<string>) => {
      for (const key of from) {
        if (!to.has(key) && (view.restorable.has(key) || view.proposed?.injectionReads?.includes(key))) return true;
      }
      return false;
    };
    const prior = previous.replacements.restores;
    if (!affectsPlan(prior, restores) && !affectsPlan(restores, prior)) {
      return { ...view, restores: effectiveRestores(view, view.plan) };
    }
  }
  const installedPackages = binding?.status === 'unsupported-card' ? snapshot?.tavern?.installation?.packages : undefined;
  const retained = installedPackages?.filter(pkg => input.packageIntents.get(pkg.packageId)?.operation !== 'remove');
  const removing = retained && retained.length !== installedPackages?.length;
  const selections = removing ? retained : proposal?.packages;
  const releases = selections ? workshopPreviewReplacementReleases(evidenceClosure, selections) : null;
  const proposed = releases && (input.proposed ?? analyzeLocalPreviewReplacements({
    core, releases, installed, restores, closure: evidenceClosure,
    installedBuiltinDlcs: proposal?.core?.installedBuiltinDlcs,
  }));
  const comparisons = compareLocalPreviewReplacements(installed, proposed);
  const observed = workshopPreviewReplacementObservations({
    snapshot, core, installed, comparisons, packageContent: input.packageContent,
  });
  const originals = restorableOriginals(proposed ? core : null, proposal, comparisons);
  const restorable = new Set(originals.keys());
  const source = workshopPreviewRemovalSource(snapshot, removing);
  const plan = binding?.status === 'exact' || removing
    ? await planWorkshopPreviewReplacements({
        core,
        source,
        releases,
        analysis: proposed,
        restored: [...originals].flatMap(([key, target]) => restores.has(key) ? [target] : []),
      })
    : emptyPlan;
  return {
    proposed, comparisons, observed, restorable, restores: effectiveRestores({ observed, restorable }, plan), plan,
    resets: resetInjectionTargets(core, comparisons, observed),
  };
}
