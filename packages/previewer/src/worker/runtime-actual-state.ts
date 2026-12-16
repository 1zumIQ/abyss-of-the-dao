import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  createLocalPreviewActualStateV1,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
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
  LocalPreviewCoreReplacementSource,
  LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';

import type { WorkshopPreviewWorkerUndo } from './runtime-action-checkpoint';
import {
  workshopPreviewCoreReplacementSource,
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
export function rebuildWorkshopPreviewActualReleases(
  actualReleases: Map<string, string>,
  evidence: WorkshopPreviewCardEvidence,
): void {
  actualReleases.clear();
  const installation = evidence.snapshot?.tavern?.installation;
  if (installation !== null && installation !== undefined) {
    for (const pkg of installation.packages) {
      actualReleases.set(pkg.packageId, pkg.version);
    }
    return;
  }
  const releasesByPackageId = new Map<
    string,
    InstalledPackageRecognitionV1['releases'][number][]
  >();
  for (const release of evidence.recognition?.releases ?? []) {
    const releases = releasesByPackageId.get(release.packageId);
    if (releases === undefined) releasesByPackageId.set(release.packageId, [release]);
    else releases.push(release);
  }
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
}

/**
 * Derives the actual state from the captured card and its evidence, and
 * reopens the package content workspaces. Returns the actual state and the
 * proposal re-based on it; the runtime commits both.
 */
export function rebuildWorkshopPreviewActualState(
  session: WorkshopPreviewCardEvidence & Readonly<{
    binding: LocalCardManifestBindingV1 | null;
    evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
    actualState: LocalPreviewActualStateV1 | null;
    proposalState: LocalPreviewProposalStateV1 | null;
    /** The built-in originals the card's originals document proved, when it was read. */
    coreOriginals?: ReadonlyMap<string, WorkshopEntryPatchJson> | null;
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): Readonly<{
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  /** The exact card as the owner of built-in replacement targets. */
  core: LocalPreviewCoreReplacementSource | null;
  /** The installed configuration's replacements; null while unverified. */
  installedReplacements: LocalPreviewReplacementAnalysis | null;
}> {
  const { snapshot, binding, recognition } = session;
  if (!snapshot || !binding || !recognition) {
    target.packageContent.clear();
    return { actualState: null, proposalState: null, core: null, installedReplacements: null };
  }
  const core = workshopPreviewCoreReplacementSource(binding, snapshot, session.coreOriginals ?? null);
  const installedReplacements = workshopPreviewInstalledReplacements({
    snapshot,
    core,
    closure: session.evidenceClosure,
  });
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure: session.evidenceClosure,
    replacements: installedReplacements,
  });
  const provisionalActual = session.actualState;
  const currentProposal = session.proposalState
    ?? createLocalPreviewProposalStateV1();
  const proposalState = provisionalActual === null
    ? selectLocalPreviewActualStateV1(currentProposal, actual)
    : hydrateLocalPreviewActualStateV1(currentProposal, actual);
  if (provisionalActual === null) {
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
  return { actualState: actual, proposalState, core, installedReplacements };
}

/**
 * The installed expected content of each patched entry of one exact release:
 * its package body workspace compares with, and restores to, that content.
 */
function installedExpectedContent(
  installed: LocalPreviewReplacementAnalysis | null | undefined,
  release: Readonly<{ packageId: string; version: string }>,
): ReadonlyMap<string, unknown> | undefined {
  const expected = new Map<string, unknown>();
  for (const target of installed?.targets ?? []) {
    if (
      target.target.packageId === release.packageId
      && target.ownerVersion === release.version
      && target.status === 'merged'
      && target.expected !== null
    ) {
      expected.set(target.target.entryId, target.expected);
    }
  }
  return expected.size === 0 ? undefined : expected;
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
  for (const release of session.evidenceClosure?.releases ?? []) {
    const key = localPreviewPackageContentKeyV1(release.packageId, release.version);
    if (packageContent.has(key)) continue;
    const releaseRecognition = recognition.releases.find((candidate) => (
      candidate.packageId === release.packageId
      && candidate.version === release.version
      && candidate.status === release.availability
    ));
    if (!releaseRecognition) continue;
    const expectedContent = installedExpectedContent(session.installedReplacements, release);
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
export function workshopPreviewActualEvidenceSelections(
  session: WorkshopPreviewCardEvidence & Readonly<{
    actualReleases: ReadonlyMap<string, string>;
  }>,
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
  }>,
): HydratedReleaseDocumentClosureV1 | null {
  const sources = [session.evidenceClosure, addition].filter(
    (candidate): candidate is HydratedReleaseDocumentClosureV1 => (
      candidate !== null
    ),
  );
  if (sources.length === 0) return null;
  const selections = new Map<string, ReleaseSelection>();
  for (const selection of workshopPreviewActualEvidenceSelections(session)) {
    selections.set(
      localPreviewPackageContentKeyV1(selection.packageId, selection.version),
      selection,
    );
  }
  for (const selection of targetSelections) {
    selections.set(
      localPreviewPackageContentKeyV1(selection.packageId, selection.version),
      selection,
    );
  }
  return composeHydratedReleaseDocumentEvidenceV1({
    sources,
    selections: [...selections.values()],
  });
}
