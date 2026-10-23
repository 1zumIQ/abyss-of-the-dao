import {
  createLocalPreviewActualStateV1,
  type LocalPreviewActualStateV1,
} from '@/modules/local-preview/domain/actual-state';
import type { LocalCardManifestBindingV1 } from '@/modules/local-preview/domain/card-manifest-binding';
import type { InstalledPackageRecognitionV1 } from '@/modules/local-preview/domain/installed-package-recognition';
import type { LocalSnapshotV1 } from '@/modules/local-preview/domain/local-snapshot';
import {
  createLocalPreviewPackageContentStateV1,
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentStateV1,
} from '@/modules/local-preview/domain/package-release-content';
import {
  createLocalPreviewProposalStateV1,
  hydrateLocalPreviewActualStateV1,
  selectLocalPreviewActualStateV1,
  type LocalPreviewProposalStateV1,
} from '@/modules/local-preview/domain/proposal';
import {
  composeHydratedReleaseDocumentEvidenceV1,
  type HydratedReleaseDocumentClosureV1,
} from '@/modules/local-preview/domain/release-document-closure';

import type { WorkshopPreviewWorkerUndo } from './runtime-action-checkpoint';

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
  const releasesByPackageId = new Map<string, InstalledPackageRecognitionV1[
    'releases'
  ]>();
  for (const release of evidence.recognition?.releases ?? []) {
    const releases = releasesByPackageId.get(release.packageId) ?? [];
    releasesByPackageId.set(release.packageId, [...releases, release]);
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
  }>,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): Readonly<{
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
}> {
  const { snapshot, binding, recognition } = session;
  if (!snapshot || !binding || !recognition) {
    target.packageContent.clear();
    return { actualState: null, proposalState: null };
  }
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure: session.evidenceClosure,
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
  });
  return { actualState: actual, proposalState };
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
    packageContent.set(key, createLocalPreviewPackageContentStateV1({
      snapshot,
      recognition: releaseRecognition,
      release,
    }));
  }
}

/**
 * The actual lane covers each Ledger release plus any recognized physical
 * release of a Ledger package at another version. A partial apply can leave
 * physical content ahead of the Ledger, and source planning must verify it.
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
  const ledgerPackageIds = new Set(
    session.snapshot?.tavern?.installation?.packages.map(
      ({ packageId }) => packageId,
    ) ?? [],
  );
  for (const release of session.recognition?.releases ?? []) {
    if (
      release.status !== 'available'
      || !ledgerPackageIds.has(release.packageId)
    ) {
      continue;
    }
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
