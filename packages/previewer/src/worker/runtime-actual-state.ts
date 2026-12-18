import { DAOYUAN_CORE_ID } from '@daoyuan/domain/entry-patch';
import {
  createLocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import { recognizedReleasesByPackage, type InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  createLocalPreviewPackageContentStateV1,
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  createLocalPreviewProposalStateV1,
  hydrateLocalPreviewActualStateV1,
  selectLocalPreviewActualStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  composeHydratedReleaseDocumentEvidenceV1,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import type {
  LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';

import type { WorkshopPreviewWorkerUndo } from './runtime-action-checkpoint';
import {
  historicalPackageReleases,
  type WorkshopPreviewReplacementSession,
  workshopPreviewInstalledReplacements,
} from './runtime-replacements';

type ReleaseSelection = Readonly<{ packageId: string; version: string }>;

/** The captured card evidence the actual lane is derived from. */
type WorkshopPreviewCardEvidence = Readonly<{
  snapshot: LocalSnapshotV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
}>;

/**
 * Records the release the card has installed for each package: the Ledger's
 * when the snapshot carries one, otherwise the one release recognized for it.
 */
export function workshopPreviewActualReleases(evidence: WorkshopPreviewCardEvidence): ReadonlyMap<string, string> {
  const actualReleases = new Map<string, string>();
  const installation = evidence.snapshot?.tavern?.installation;
  if (installation !== null && installation !== undefined) {
    for (const pkg of installation.packages) {
      actualReleases.set(pkg.packageId, pkg.version);
    }
    return actualReleases;
  }
  if (!evidence.recognition) return actualReleases;
  const releasesByPackageId = recognizedReleasesByPackage(evidence.recognition);
  for (const [packageId, releases] of releasesByPackageId) {
    const release = releases.length === 1 ? releases[0] : undefined;
    if (
      release
      && (
        release.status === 'available'
        || release.status === 'yanked'
        || release.status === 'withdrawn'
      )
    ) {
      actualReleases.set(packageId, release.version);
    }
  }
  return actualReleases;
}

/**
 * Derives the actual state from the captured card and its evidence, and
 * reopens the package content workspaces. The proposal owns its actual baseline.
 */
export function rebuildWorkshopPreviewActualState(
  session: WorkshopPreviewCardEvidence & Readonly<{
    binding: LocalCardManifestBindingV1 | null;
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    proposalState: LocalPreviewProposalStateV1 | null;
    core: WorkshopPreviewReplacementSession['core'];
    bound?: Parameters<typeof workshopPreviewInstalledReplacements>[0]['bound'];
    bodyHashes?: Map<string, string> | undefined;
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): Readonly<{
  proposalState: LocalPreviewProposalStateV1 | null;
  /** The installed configuration's replacements; null while unverified. */
  installedReplacements: LocalPreviewReplacementAnalysis | null;
}> {
  const { snapshot, binding, recognition } = session;
  if (!snapshot || !binding || !recognition) {
    target.packageContent.clear();
    return { proposalState: null, installedReplacements: null };
  }
  const installedReplacements = workshopPreviewInstalledReplacements({
    snapshot,
    core: session.core,
    bodyHashes: session.bodyHashes,
    bound: session.bound,
    closure: session.evidenceClosure,
  });
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure: session.evidenceClosure,
    replacements: installedReplacements,
    verifiedOriginals: session.core?.verified,
  });
  const currentProposal = session.proposalState
    ?? createLocalPreviewProposalStateV1();
  const proposalState = currentProposal.actual === null
    ? selectLocalPreviewActualStateV1(currentProposal, actual)
    : hydrateLocalPreviewActualStateV1(currentProposal, actual);
  if (currentProposal.actual === null) {
    // Pre-card undo frames cannot restore a selected card safely.
    target.undo.length = 0;
  }
  target.packageContent.clear();
  addWorkshopPreviewPhysicalPackageContent(target.packageContent, {
    snapshot,
    recognition,
    evidenceClosure: session.evidenceClosure,
    installedReplacements,
  });
  return { proposalState, installedReplacements };
}

function installedExpectedContent(installed: LocalPreviewReplacementAnalysis | null | undefined) {
  const byRelease = new Map<string, Map<string, unknown>>();
  for (const item of installed?.targets ?? []) {
    if (item.status !== 'merged' || item.target.packageId === DAOYUAN_CORE_ID) continue;
    const key = localPreviewPackageContentKeyV1(item.target.packageId, item.ownerVersion);
    const entries = byRelease.get(key) ?? new Map<string, unknown>();
    entries.set(item.target.entryId, item.expected);
    byRelease.set(key, entries);
  }
  return byRelease;
}

/**
 * Opens a body workspace for each hydrated release that is physically
 * present. A proposal can hydrate such a release after the actual lane, so
 * commits add missing workspaces without replacing edited ones.
 */
export function addWorkshopPreviewPhysicalPackageContent(
  packageContent: Map<string, LocalPreviewPackageContentStateV1>,
  session: WorkshopPreviewCardEvidence & Readonly<{
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    /** Patched entries of an installed release compare with their installed expected content. */
    installedReplacements?: LocalPreviewReplacementAnalysis | null;
  }>,
): void {
  const { snapshot, recognition } = session;
  if (!snapshot || !recognition) return;
  const byPackage = recognizedReleasesByPackage(recognition);
  let expected: ReturnType<typeof installedExpectedContent> | undefined;
  for (const release of session.evidenceClosure?.releases ?? []) {
    const key = localPreviewPackageContentKeyV1(release.packageId, release.version);
    if (packageContent.has(key)) continue;
    const releaseRecognition = byPackage.get(release.packageId)?.find((candidate) => (
      candidate.version === release.version
      && candidate.status === release.availability
    ));
    if (!releaseRecognition) continue;
    expected ??= installedExpectedContent(session.installedReplacements);
    const expectedContent = expected.get(key);
    packageContent.set(key, createLocalPreviewPackageContentStateV1({
      snapshot,
      recognition: releaseRecognition,
      release,
      ...(expectedContent === undefined ? {} : { expectedContent }),
    }));
  }
}

/**
 * The actual lane covers each Ledger release and every available physical
 * release. A partial apply can leave a new package or version outside the
 * Ledger; its source evidence must survive changes to the target selection.
 */
export function workshopPreviewEvidenceSelections(
  session: WorkshopPreviewCardEvidence & Readonly<{
    actualReleases: ReadonlyMap<string, string>;
  }>,
  targetSelections: readonly ReleaseSelection[] = [],
): readonly ReleaseSelection[] {
  const selections = new Map<string, ReleaseSelection>();
  for (const [packageId, version] of session.actualReleases) {
    selections.set(
      localPreviewPackageContentKeyV1(packageId, version),
      Object.freeze({ packageId, version }),
    );
  }
  for (const release of session.recognition?.releases ?? []) {
    if (release.status !== 'available') continue;
    selections.set(
      localPreviewPackageContentKeyV1(release.packageId, release.version),
      Object.freeze({ packageId: release.packageId, version: release.version }),
    );
  }
  for (const selection of targetSelections) {
    selections.set(localPreviewPackageContentKeyV1(selection.packageId, selection.version), selection);
  }
  return [...selections.values()];
}

/**
 * Adds newly hydrated evidence to the session's closure, keeping the actual
 * lane's selections alongside the given target selections.
 */
export function composeWorkshopPreviewEvidenceClosure(
  addition: HydratedReleaseDocumentClosureV1 | null,
  targetSelections: readonly ReleaseSelection[],
  session: WorkshopPreviewCardEvidence & Readonly<{
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    actualReleases: ReadonlyMap<string, string>;
    installedReplacements?: LocalPreviewReplacementAnalysis | null;
  }>,
): HydratedReleaseDocumentClosureV1 | null {
  const sources = [session.evidenceClosure, addition].filter(
    (candidate): candidate is HydratedReleaseDocumentClosureV1 => (
      candidate !== null
    ),
  );
  if (sources.length === 0) return null;
  const history = session.installedReplacements?.targets.flatMap(historicalPackageReleases) ?? [];
  const selected = addition ? [...addition.releases, ...addition.withdrawn] : targetSelections;
  return composeHydratedReleaseDocumentEvidenceV1({
    sources,
    selections: workshopPreviewEvidenceSelections(session, [...selected, ...history]),
  });
}
