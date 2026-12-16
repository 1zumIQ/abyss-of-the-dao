import {
  DAOYUAN_CORE_ID,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import {
  createLocalPreviewCoreReplacementSource,
  createLocalPreviewDocumentCoreOriginals,
  localPreviewCoreObservedContentMatches,
} from '@daoyuan/previewer/domain/core-originals';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { LocalPreviewProposalStateV1 } from '@daoyuan/previewer/domain/proposal';
import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import {
  analyzeLocalPreviewReplacements,
  EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1,
  localPreviewReplacementOriginal,
  localPreviewReplacementTargetKey,
  type LocalPreviewCoreReplacementSource,
  type LocalPreviewReplacementAnalysis,
  type LocalPreviewReplacementObservation,
  type LocalPreviewReplacementPreview,
  type LocalPreviewReplacementRelease,
} from '@daoyuan/previewer/domain/replacements';

type ReleaseSelection = Readonly<{ packageId: string; version: string }>;

type CapturedInstallation = NonNullable<NonNullable<LocalSnapshotV1['tavern']>['installation']>;

/** The replacement records of a captured Installation Ledger. */
export type WorkshopPreviewLedgerReplacement = CapturedInstallation['replacements'][number];

/**
 * The exact verified releases of a selection, or null when any of their
 * signed ReleaseDocuments has not been hydrated: an analysis never guesses a
 * release it cannot read.
 */
function workshopPreviewReplacementReleases(
  closure: HydratedReleaseDocumentClosureV1 | null,
  selections: readonly ReleaseSelection[],
): readonly LocalPreviewReplacementRelease[] | null {
  const documents = new Map((closure?.releases ?? []).map((release) => (
    [localPreviewPackageContentKeyV1(release.packageId, release.version), release] as const
  )));
  const releases: LocalPreviewReplacementRelease[] = [];
  for (const { packageId, version } of selections) {
    const hydrated = documents.get(localPreviewPackageContentKeyV1(packageId, version));
    if (hydrated === undefined) return null;
    releases.push(Object.freeze({ packageId, version, document: hydrated.document }));
  }
  return Object.freeze(releases);
}

/**
 * The exact card as the owner of built-in targets, when the card is
 * registered. Originals its card originals document proved come first; the
 * others restore from the exact capture.
 */
export function workshopPreviewCoreReplacementSource(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
  documentOriginals: ReadonlyMap<string, WorkshopEntryPatchJson> | null = null,
): LocalPreviewCoreReplacementSource | null {
  if (binding === null || snapshot === null) return null;
  return documentOriginals === null
    ? createLocalPreviewCoreReplacementSource(binding, snapshot)
    : createLocalPreviewCoreReplacementSource(
      binding,
      snapshot,
      createLocalPreviewDocumentCoreOriginals(documentOriginals),
    );
}

/** The replacements a captured Installation Ledger records; an ordinary card file records none. */
export function workshopPreviewLedgerReplacements(
  snapshot: LocalSnapshotV1 | null,
): readonly WorkshopPreviewLedgerReplacement[] {
  return snapshot?.tavern?.installation?.replacements ?? [];
}

/**
 * The installed configuration's replacements. Only the captured Ledger proves
 * that a provider is installed, so a capture that records none has none, and
 * content that happens to match a patched body never counts. Each recorded
 * target keeps the owner version the Ledger records its content was computed
 * from, which differs from the current card's after the card was replaced.
 * Null while a recorded release's signed document is not yet verified.
 */
export function workshopPreviewInstalledReplacements(input: Readonly<{
  snapshot: LocalSnapshotV1 | null;
  core: LocalPreviewCoreReplacementSource | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
}>): LocalPreviewReplacementAnalysis | null {
  const installation = input.snapshot?.tavern?.installation;
  if (installation === null || installation === undefined || installation.replacements.length === 0) {
    return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;
  }
  const releases = workshopPreviewReplacementReleases(
    input.closure,
    installation.packages.map(({ packageId, version }) => ({ packageId, version })),
  );
  if (releases === null) return null;
  const analysis = analyzeLocalPreviewReplacements({ core: input.core, releases });
  const recorded = recordedOwnerVersions(installation.replacements);
  if (analysis.targets.every(({ target, ownerVersion }) => (
    (recorded.get(localPreviewReplacementTargetKey(target)) ?? ownerVersion) === ownerVersion
  ))) {
    return analysis;
  }
  return deepFreezeLocalPreviewValue({
    ...analysis,
    targets: analysis.targets.map((target) => ({
      ...target,
      ownerVersion: recorded.get(localPreviewReplacementTargetKey(target.target)) ?? target.ownerVersion,
    })),
  });
}

/** The owner version each recorded target's content was computed from, by target key. */
function recordedOwnerVersions(
  records: readonly WorkshopPreviewLedgerReplacement[],
): ReadonlyMap<string, string> {
  return new Map(records.map(({ target, ownerVersion }) => [localPreviewReplacementTargetKey(target), ownerVersion] as const));
}

/** The releases a proposal selects, or null before their documents are verified. */
export function workshopPreviewProposalReplacementReleases(
  proposal: LocalPreviewProposalStateV1 | null,
  closure: HydratedReleaseDocumentClosureV1 | null,
): readonly LocalPreviewReplacementRelease[] | null {
  if (proposal === null) return null;
  const selections: ReleaseSelection[] = [];
  for (const pkg of proposal.packages) {
    if (pkg.version === null) return null;
    selections.push({ packageId: pkg.id, version: pkg.version });
  }
  return workshopPreviewReplacementReleases(closure, selections);
}

function isCoreTarget(target: WorkshopEntryPatchTarget): boolean {
  return target.packageId === DAOYUAN_CORE_ID;
}

/**
 * What the current installation expects of one built-in target: its merged
 * content while installed providers patch it, otherwise its published
 * original. Null when that cannot be established.
 */
function installedCoreExpectation(
  target: WorkshopEntryPatchTarget,
  installed: LocalPreviewReplacementAnalysis | null,
  core: LocalPreviewCoreReplacementSource,
): WorkshopEntryPatchJson | null {
  if (installed === null) return null;
  const key = localPreviewReplacementTargetKey(target);
  const patched = installed.targets.find((candidate) => (
    localPreviewReplacementTargetKey(candidate.target) === key
  ));
  if (patched !== undefined) return patched.status === 'merged' ? patched.expected : null;
  return core.original(target.entryId);
}

/**
 * How each proposed target's captured content compares with what the current
 * installation expects of it, on controlled content only. `differs` is a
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
  binding: LocalCardManifestBindingV1 | null;
  core: LocalPreviewCoreReplacementSource | null;
  installed: LocalPreviewReplacementAnalysis | null;
  proposed: LocalPreviewReplacementAnalysis | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
}>): ReadonlyMap<string, LocalPreviewReplacementObservation> {
  const observed = new Map<string, LocalPreviewReplacementObservation>();
  const installedVersions = new Map(
    (input.snapshot?.tavern?.installation?.packages ?? []).map(({ packageId, version }) => (
      [packageId, version] as const
    )),
  );
  const definitions = new Map(input.binding?.status === 'exact'
    ? input.binding.manifest.entries.map((entry) => [entry.entryId, entry] as const)
    : []);
  const located = new Map((input.binding?.entries ?? []).map((entry) => [entry.entryId, entry] as const));
  const recorded = recordedOwnerVersions(workshopPreviewLedgerReplacements(input.snapshot));
  for (const target of input.proposed?.targets ?? []) {
    const key = localPreviewReplacementTargetKey(target.target);
    const recordedOwnerVersion = recorded.get(key);
    let observation: LocalPreviewReplacementObservation = 'unverified';
    if (recordedOwnerVersion !== undefined && recordedOwnerVersion !== target.ownerVersion) {
      observation = 'owner-changed';
    } else if (isCoreTarget(target.target)) {
      const definition = definitions.get(target.target.entryId);
      const binding = located.get(target.target.entryId);
      const expected = input.core === null || input.snapshot === null
        ? null
        : installedCoreExpectation(target.target, input.installed, input.core);
      const matches = definition === undefined
        || binding === undefined
        || binding.sourceIndex === null
        || expected === null
        || input.snapshot === null
        ? null
        : localPreviewCoreObservedContentMatches(definition, input.snapshot, binding.sourceIndex, expected);
      observation = matches === null ? 'unverified' : matches ? 'expected' : 'differs';
    } else if (installedVersions.get(target.target.packageId) === target.ownerVersion) {
      const content = input.packageContent.get(localPreviewPackageContentKeyV1(
        target.target.packageId,
        target.ownerVersion,
      ));
      const entry = content?.entries.find(({ entryId }) => entryId === target.target.entryId);
      observation = entry === undefined
        ? 'unverified'
        : entry.actual.contentStatus === 'exact'
          ? 'expected'
          : entry.actual.contentStatus === 'modified-package-content'
            ? 'differs'
            : 'unverified';
    }
    observed.set(key, observation);
  }
  return observed;
}

/**
 * The restores that still apply: a target the player asked to restore whose
 * captured content differs from what is expected of it.
 */
function workshopPreviewEffectiveReplacementRestores(
  restores: ReadonlySet<string>,
  observed: ReadonlyMap<string, LocalPreviewReplacementObservation>,
): ReadonlySet<string> {
  return new Set([...restores].filter((key) => observed.get(key) === 'differs'));
}

/** Everything the projection shows about replacements, after one commit. */
function createWorkshopPreviewReplacementPreview(input: Readonly<{
  installed: LocalPreviewReplacementAnalysis | null;
  proposed: LocalPreviewReplacementAnalysis | null;
  observed: ReadonlyMap<string, LocalPreviewReplacementObservation>;
  restores: ReadonlySet<string>;
}>): LocalPreviewReplacementPreview {
  return Object.freeze({
    actual: input.installed,
    proposed: input.proposed,
    observed: input.observed,
    restores: workshopPreviewEffectiveReplacementRestores(input.restores, input.observed),
  });
}

/** One target a plan keeps in step with its final providers. */
export type WorkshopPreviewPlannedReplacement = Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: ReleaseDocumentEntry['type'];
  /** The final owner's exact version: the card's core version or the owner release's. */
  ownerVersion: string;
  /** The final provider set in merge order; empty restores the owner's original. */
  declarations: readonly WorkshopEntryPatchDeclarationRef[];
  /** The expected content after the apply. */
  content: WorkshopEntryPatchJson;
  write: 'reconcile' | 'restore';
}>;

export type WorkshopPreviewReplacementPlan =
  | Readonly<{ status: 'planned'; replacements: readonly WorkshopPreviewPlannedReplacement[] }>
  /** A target blocks the plan; nothing about it may be written. */
  | Readonly<{ status: 'blocked'; target: WorkshopEntryPatchTarget | null }>;

function blocked(target: WorkshopEntryPatchTarget | null): WorkshopPreviewReplacementPlan {
  return Object.freeze({ status: 'blocked', target });
}

/**
 * The replacements a source-target plan lists: every target with a provider
 * in the final configuration, with its merged content; every target the
 * Ledger records that loses its last provider while its owner stays, restored
 * to the final owner's original; never a target whose owner package leaves.
 * Any target that cannot be merged, or whose original is unavailable, blocks
 * the whole plan before any write.
 */
export function planWorkshopPreviewReplacements(input: Readonly<{
  core: LocalPreviewCoreReplacementSource | null;
  /** The replacements the captured Ledger records. */
  source: readonly WorkshopPreviewLedgerReplacement[];
  /** The final configuration's exact releases, or null when one is unverified. */
  releases: readonly LocalPreviewReplacementRelease[] | null;
  /** The final configuration's analysis; derived from `releases` when omitted. */
  analysis?: LocalPreviewReplacementAnalysis | null;
  /** Target keys the player asked to restore, already limited to edited targets. */
  restores: ReadonlySet<string>;
}>): WorkshopPreviewReplacementPlan {
  const releases = input.releases;
  if (releases === null) {
    // Unverified final releases can only keep a Ledger without replacements:
    // their patches, if any, are then recorded nowhere to keep in step.
    return input.source.length === 0
      ? Object.freeze({ status: 'planned', replacements: Object.freeze([]) })
      : blocked(input.source[0]!.target);
  }
  const analysis = input.analysis ?? analyzeLocalPreviewReplacements({ core: input.core, releases });
  if (analysis === null) return blocked(null);
  for (const issue of analysis.issues) {
    return blocked(issue.kind === 'target'
      ? issue.target
      : { packageId: DAOYUAN_CORE_ID, entryId: issue.entryId });
  }
  const planned: WorkshopPreviewPlannedReplacement[] = [];
  const listed = new Set<string>();
  for (const target of analysis.targets) {
    if (target.status !== 'merged' || target.expected === null) return blocked(target.target);
    const key = localPreviewReplacementTargetKey(target.target);
    listed.add(key);
    planned.push(Object.freeze({
      target: target.target,
      kind: target.kind,
      ownerVersion: target.ownerVersion,
      declarations: target.declarations,
      content: target.expected,
      write: input.restores.has(key) ? 'restore' : 'reconcile',
    }));
  }
  const finalVersions = new Map(releases.map(({ packageId, version }) => [packageId, version] as const));
  for (const record of input.source) {
    const key = localPreviewReplacementTargetKey(record.target);
    if (listed.has(key)) continue;
    const ownerVersion = isCoreTarget(record.target)
      ? input.core?.version
      : finalVersions.get(record.target.packageId);
    // The owner package leaves with its entries: nothing to restore.
    if (ownerVersion === undefined) continue;
    const original = localPreviewReplacementOriginal({ core: input.core, releases, target: record.target });
    if (original === null) return blocked(record.target);
    listed.add(key);
    planned.push(Object.freeze({
      target: Object.freeze({ packageId: record.target.packageId, entryId: record.target.entryId }),
      kind: record.kind,
      ownerVersion,
      declarations: Object.freeze([]),
      content: original,
      write: input.restores.has(key) ? 'restore' : 'reconcile',
    }));
  }
  planned.sort((left, right) => compareUtf16CodeUnits(
    localPreviewReplacementTargetKey(left.target),
    localPreviewReplacementTargetKey(right.target),
  ));
  return Object.freeze({ status: 'planned', replacements: Object.freeze(planned) });
}

/** The key under which the expected-content hash of one planned target is kept. */
export function workshopPreviewReplacementContentKey(
  replacement: Pick<WorkshopPreviewPlannedReplacement, 'target' | 'kind' | 'content'>,
): string {
  return canonicalizeJson({
    target: { packageId: replacement.target.packageId, entryId: replacement.target.entryId },
    kind: replacement.kind,
    content: replacement.content,
  });
}

/**
 * Hashes every planned target's expected content with the one function the
 * Tavern host also uses. The digest is asynchronous, so the Worker computes it
 * after each commit and a plan, built synchronously, only reads it.
 */
async function hashWorkshopPreviewPlannedReplacements(
  plan: WorkshopPreviewReplacementPlan,
  previous: ReadonlyMap<string, string> = new Map(),
): Promise<ReadonlyMap<string, string>> {
  const hashes = new Map<string, string>();
  if (plan.status !== 'planned') return hashes;
  for (const replacement of plan.replacements) {
    const key = workshopPreviewReplacementContentKey(replacement);
    if (hashes.has(key)) continue;
    hashes.set(key, previous.get(key) ?? await workshopReplacementContentSha256({
      target: replacement.target,
      kind: replacement.kind,
      content: replacement.content,
    }));
  }
  return hashes;
}

/** What a Tavern apply plan reads of replacements, derived after each commit. */
export type WorkshopPreviewReplacementPlanInput = Readonly<{
  core: LocalPreviewCoreReplacementSource | null;
  /** Targets to restore: requested by the player and still edited. */
  restores: ReadonlySet<string>;
  /** Expected-content hashes of every target the current plans list. */
  contentSha256: ReadonlyMap<string, string>;
}>;

export type WorkshopPreviewReplacementView = Readonly<{
  preview: LocalPreviewReplacementPreview;
  plan: WorkshopPreviewReplacementPlanInput;
}>;

/** The Worker's replacement session: see the action checkpoint. */
type WorkshopPreviewReplacementSessionInput = Readonly<{
  core: LocalPreviewCoreReplacementSource | null;
  installed: LocalPreviewReplacementAnalysis | null;
  restores: ReadonlySet<string>;
}>;

/**
 * Derives the replacement preview of the committed state and hashes the
 * expected content of every target a plan built now would list: the
 * proposal's, or an unsupported card's removal. Hashes of unchanged content
 * are reused.
 */
export async function refreshWorkshopPreviewReplacementView(input: Readonly<{
  snapshot: LocalSnapshotV1 | null;
  binding: LocalCardManifestBindingV1 | null;
  proposal: LocalPreviewProposalStateV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: ReadonlyMap<string, Readonly<{ operation: string }>>;
  replacements: WorkshopPreviewReplacementSessionInput;
  previous: WorkshopPreviewReplacementView | null;
}>): Promise<WorkshopPreviewReplacementView> {
  const { core, installed, restores } = input.replacements;
  const proposalReleases = workshopPreviewProposalReplacementReleases(input.proposal, input.evidenceClosure);
  const proposed = proposalReleases === null
    ? null
    : analyzeLocalPreviewReplacements({ core, releases: proposalReleases });
  const observed = workshopPreviewReplacementObservations({
    snapshot: input.snapshot,
    binding: input.binding,
    core,
    installed,
    proposed,
    packageContent: input.packageContent,
  });
  const preview = createWorkshopPreviewReplacementPreview({ installed, proposed, observed, restores });
  const source = workshopPreviewLedgerReplacements(input.snapshot);
  const plans: WorkshopPreviewReplacementPlan[] = [];
  if (input.binding?.status === 'exact' && proposalReleases !== null) {
    plans.push(planWorkshopPreviewReplacements({
      core,
      source,
      releases: proposalReleases,
      analysis: proposed,
      restores: preview.restores,
    }));
  }
  const removals = new Set([...input.packageIntents]
    .filter(([, intent]) => intent.operation === 'remove')
    .map(([packageId]) => packageId));
  if (input.binding?.status === 'unsupported-card' && removals.size > 0) {
    plans.push(planWorkshopPreviewReplacements({
      core,
      source,
      releases: workshopPreviewRetainedReleases(input.snapshot, input.evidenceClosure, removals),
      restores: new Set(),
    }));
  }
  const contentSha256 = new Map<string, string>();
  for (const plan of plans) {
    for (const [key, hash] of await hashWorkshopPreviewPlannedReplacements(
      plan,
      input.previous?.plan.contentSha256,
    )) {
      contentSha256.set(key, hash);
    }
  }
  return Object.freeze({
    preview,
    plan: Object.freeze({ core, restores: preview.restores, contentSha256 }),
  });
}

/** The Ledger's releases that a package removal keeps, or null when one is unverified. */
export function workshopPreviewRetainedReleases(
  snapshot: LocalSnapshotV1 | null,
  closure: HydratedReleaseDocumentClosureV1 | null,
  removals: ReadonlySet<string>,
): readonly LocalPreviewReplacementRelease[] | null {
  return workshopPreviewReplacementReleases(
    closure,
    (snapshot?.tavern?.installation?.packages ?? [])
      .filter(({ packageId }) => !removals.has(packageId))
      .map(({ packageId, version }) => ({ packageId, version })),
  );
}
