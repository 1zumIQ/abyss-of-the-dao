import { injectionId, isCardOwner } from '@daoyuan/content/workshop-identity';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { directoryUids } from '@daoyuan/card-data/bundles';
import type { WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  isWorkshopCharacterPoolLegacyBody,
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolLegacyReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { isWorkshopReplacementEntry, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  bindWorkshopEntryPatches,
  replacementTargetsToRestore,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { startWorkshopReplacementDigest } from '@daoyuan/domain/tavern/replacement-content';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { createLocalPreviewCoreReplacementSource } from '@daoyuan/previewer/domain/core-originals';
import { capturedInstallationIndex } from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import { hydratedReleaseLookup, previewReleaseEntries, type ExactPackageReleaseSelectionV1, type HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import { canRestoreObservedContent, type InstalledContentObservation } from '@daoyuan/previewer/domain/installed-content';
import {
  analyzeLocalPreviewReplacements,
  blockingReplacementTarget,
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
  return source.filter(record => !(
    isCardOwner(record.target.packageId)
    && record.declarations.every(({ packageId }) => recorded.includes(packageId))
  ));
}

/**
 * The installed configuration's replacements. Only the captured Ledger proves
 * that a provider is installed, so a capture that records none has none, and
 * content that happens to match a patched body never counts. Each recorded
 * target keeps the owner version the Ledger records its content was computed
 * from, which differs from the current card's after the card was replaced.
 * Null while a recorded release's signed document is not yet verified.
 */
export function bindInstalledReplacements(
  snapshot: LocalSnapshotV1 | null, closure: HydratedReleaseDocumentClosureV1 | null,
) {
  const installation = snapshot?.tavern?.installation;
  if (!installation?.replacements.length) return;
  const releases = workshopPreviewReplacementReleases(closure, installation.packages);
  if (!releases) return null;
  const owners = new Map(releases.map(release => [release.packageId, release]));
  const groups = [];
  for (const record of installation.replacements) {
    const bound = bindWorkshopEntryPatches(record, ({ packageId, version }) => {
      if (packageId === injectionId && installation.installedBuiltinDlcs?.includes(injectionId)) {
        if (owners.has(packageId) || version !== record.ownerVersion) return undefined;
        return workshopEntriesById(injectionReplacements(version));
      }
      const provider = owners.get(packageId);
      if (provider?.version !== version) return undefined;
      return workshopEntriesById(previewReleaseEntries(provider.document).replacements);
    });
    if (!bound.patches) return null;
    const { target, kind, ownerVersion } = record;
    groups.push({ target, kind, ownerVersion, declarations: bound.patches });
  }
  return { owners, groups };
}

export function workshopPreviewInstalledReplacements(input: Readonly<{
  snapshot: LocalSnapshotV1 | null;
  core: LocalPreviewCoreReplacementSource | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
}>, bound = bindInstalledReplacements(input.snapshot, input.closure)): LocalPreviewReplacementAnalysis | null {
  if (bound === undefined) return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;
  if (!bound) return null;
  const { owners, groups } = bound;
  const targets = [];
  for (const group of groups) {
    const { target, kind } = group;
    const ownerKind = isCardOwner(target.packageId)
      ? input.core?.definitions.get(target.entryId)?.kind
      : owners.get(target.packageId)?.document.entries[target.entryId]?.type;
    if (ownerKind !== kind) return null;
    targets.push(mergeLocalPreviewTarget(group, input.core, owners, input.closure));
  }
  return deepFreezeLocalPreviewValue({ targets, issues: [] });
}

/**
 * How each proposed target's captured content compares with what the current
 * installation expects of it, on controlled content only. `modified` is a
 * local edit that changing its patches or a restore discards; a target the
 * proposal newly patches still holds its expected original, so it never
 * reads as edited. A package-owned target is read through its package body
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
    if (recordedOwnerVersion !== undefined && recordedOwnerVersion !== target.ownerVersion) {
      observation = 'owner-changed';
    } else if (physicalId && input.core && input.installed) {
      const expected = before ? before.content : input.core.original(physicalId);
      if (expected !== null) observation = input.core.compare(physicalId, expected) ?? 'unverified';
      // The retired injection component wrote the reviewed template in place: not a local edit.
      const core = input.core;
      if (observation === 'modified' && !before
        && legacyPoolTemplates(target, core.original(physicalId)).some(body => core.compare(physicalId, body) === 'exact')) {
        observation = 'exact';
      }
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
 * The reviewed Workshop bodies a legacy card may hold in a slot Regex that
 * injection now patches: its current template and the superseded ones.
 */
function legacyPoolTemplates(
  target: LocalPreviewReplacementTarget,
  original: WorkshopEntryPatchJson | null,
): readonly WorkshopEntryPatchJson[] {
  const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(member => member.sourceEntryId === target.target.entryId);
  if (slot < 0 || !target.content || !target.declarations.some(({ packageId }) => packageId === injectionId)) return [];
  const content = target.content;
  const replaceStrings = workshopCharacterPoolLegacyReplaceStrings(target.ownerVersion, slot);
  const originalObject = original && typeof original === 'object' && !Array.isArray(original)
    ? original as Record<string, unknown>
    : null;
  return [
    content,
    ...replaceStrings.map(replaceString => ({ ...content, replaceString })),
    ...(originalObject ? replaceStrings.map(replaceString => ({ ...originalObject, replaceString })) : []),
  ];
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
  /** Whether the captured card predates Ledger-recorded built-in DLC membership. */
  legacyPool?: boolean;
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
  // Legacy captures (Ledger v2-v4 or unrecorded) did not store pool patches.
  // If the captured Core still holds a reviewed pool template and the new
  // proposal no longer selects the injection DLC, force-restore the original
  // slot Regexes so Tavern writes them back even when source.replacements is empty.
  const injectionSelected = analysis.targets.some(({ declarations }) => (
    declarations.some(({ packageId }) => packageId === injectionId)
  ));
  const compare = input.core?.compare;
  if (input.legacyPool !== false && !injectionSelected && input.core && compare) {
    const pendingKeys = new Set(pending.map(({ target }) => localPreviewReplacementTargetKey(target)));
    for (const { target } of injectionReplacements(input.core.version)) {
      const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(
        member => member.sourceEntryId === target.entryId,
      );
      const original = input.core.original(target.entryId);
      const originalObject = original && typeof original === 'object' && !Array.isArray(original)
        ? original as Record<string, unknown> : null;
      if (slot < 0 || originalObject === null) continue;
      const originalFindRegex = typeof originalObject.findRegex === 'string' ? originalObject.findRegex : undefined;
      const candidates = workshopCharacterPoolLegacyReplaceStrings(input.core.version, slot).flatMap(replaceString => (
        [originalFindRegex, workshopCharacterPoolFindRegex(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.slot)]
          .filter((findRegex): findRegex is string => findRegex !== undefined)
          .map(findRegex => ({ ...originalObject, findRegex, replaceString }))
      ));
      const legacy = candidates.find(candidate => (
        isWorkshopCharacterPoolLegacyBody(input.core!.version, slot, candidate, originalFindRegex)
          && compare(target.entryId, candidate) === 'exact'
      ));
      const key = localPreviewReplacementTargetKey({ packageId: DAOYUAN_CORE_ID, entryId: target.entryId });
      if (legacy && !pendingKeys.has(key)) {
        pending.push({
          target: { packageId: DAOYUAN_CORE_ID, entryId: target.entryId },
          kind: 'regex',
          declarations: [],
          write: 'restore',
          content: original,
        });
        pendingKeys.add(key);
      }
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

export type WorkshopPreviewReplacementView = LocalPreviewReplacementPreview & Readonly<{ plan: ReplacementPlan }>;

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
  const effectiveRestores = (observed: LocalPreviewReplacementPreview['observed']) =>
    new Set([...restores].filter(key => canRestoreObservedContent(observed.get(key))));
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
    const nextRestores = effectiveRestores(view.observed);
    // A directory restore can change which body passes the injection check.
    const recheck = view.proposed?.targets.some(({ target }) => {
      if (target.packageId !== DAOYUAN_CORE_ID) return false;
      const binding = core?.definitions.get(target.entryId)?.sourceBinding;
      if (binding?.sourceType !== 'worldbook'
        || !Object.values(directoryUids).some(uid => uid === binding.sourceId)) return false;
      const key = localPreviewReplacementTargetKey(target);
      return view.restores.has(key) !== nextRestores.has(key);
    });
    if (!recheck) return { ...view, restores: nextRestores };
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
  const source = workshopPreviewRemovalSource(snapshot, removing);
  const plan = binding?.status === 'exact' || removing
    ? await planWorkshopPreviewReplacements({
        core,
        source,
        releases,
        analysis: proposed,
        legacyPool: snapshot?.tavern?.installation?.installedBuiltinDlcs === undefined,
      })
    : emptyPlan;
  return { proposed, comparisons, observed, restores: effectiveRestores(observed), plan };
}
