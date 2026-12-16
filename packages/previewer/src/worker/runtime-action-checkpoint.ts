import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type {
  HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import type {
  InstalledPackageRecognitionV1,
} from '@daoyuan/previewer/domain/installed-package-recognition';
import type {
  LocalCardManifestBindingV1,
} from '@daoyuan/previewer/domain/card-manifest-binding';
import type {
  LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import type {
  LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type {
  LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import type {
  LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import type {
  LocalPreviewCoreReplacementSource,
  LocalPreviewReplacementAnalysis,
} from '@daoyuan/previewer/domain/replacements';
import type {
  LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';

import type { WorkshopPreviewReplacementView } from './runtime-replacements';

import {
  type WorkshopPreviewPackageIntentCheckpoint,
  type WorkshopPreviewPackageIntentCoordinator,
  type WorkshopPreviewPackageIntentUndo,
} from './runtime-package-intents';

export type WorkshopPreviewProposalUndo = Readonly<{
  kind: 'proposal';
  previousEvidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  previousPackageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  intents: readonly WorkshopPreviewPackageIntentUndo[];
}>;

type WorkshopPreviewDirectIntentUndo =
  WorkshopPreviewPackageIntentUndo & Readonly<{
    kind: 'direct-intent';
  }>;

type WorkshopPreviewPackageContentUndo = Readonly<{
  kind: 'package-content';
  key: string;
  previousPackageContent: LocalPreviewPackageContentStateV1;
}>;

/** Restore intents are undone like switch edits; nothing else changes with them. */
type WorkshopPreviewReplacementRestoreUndo = Readonly<{
  kind: 'replacement-restore';
  previousRestores: ReadonlySet<string>;
}>;

export type WorkshopPreviewWorkerUndo =
  | WorkshopPreviewProposalUndo
  | Readonly<{ kind: 'switch'; previous: readonly [string, LocalPreviewPackageContentStateV1] | null }>
  | WorkshopPreviewDirectIntentUndo
  | WorkshopPreviewPackageContentUndo
  | WorkshopPreviewReplacementRestoreUndo;

/**
 * The Worker's replacement state: the card as owner of built-in targets, the
 * installed analysis, and the targets the player asked to restore, by key.
 */
export type WorkshopPreviewReplacementSession = Readonly<{
  originals: ReadonlyMap<string, WorkshopEntryPatchJson> | null;
  core: LocalPreviewCoreReplacementSource | null;
  installed: LocalPreviewReplacementAnalysis | null;
  restores: ReadonlySet<string>;
}>;

export const EMPTY_WORKSHOP_PREVIEW_REPLACEMENT_SESSION: WorkshopPreviewReplacementSession = Object.freeze({
  originals: null,
  core: null,
  installed: null,
  restores: Object.freeze(new Set<string>()),
});

export type WorkshopPreviewWorkerActionCheckpoint = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  baseline: number;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  packageIntentState: WorkshopPreviewPackageIntentCheckpoint;
  undo: readonly WorkshopPreviewWorkerUndo[];
  actualReleases: readonly (readonly [string, string])[];
  replacements: WorkshopPreviewReplacementSession;
  replacementView: WorkshopPreviewReplacementView | null;
  lastStableProjection: LocalPreviewProjectionV1;
}>;

type WorkshopPreviewWorkerCheckpointSource = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  baseline: number;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: WorkshopPreviewPackageIntentCoordinator;
  undo: readonly WorkshopPreviewWorkerUndo[];
  actualReleases: ReadonlyMap<string, string>;
  replacements: WorkshopPreviewReplacementSession;
  replacementView: WorkshopPreviewReplacementView | null;
  lastStableProjection: LocalPreviewProjectionV1;
}>;

export function createWorkshopPreviewWorkerActionCheckpoint(
  source: WorkshopPreviewWorkerCheckpointSource,
): WorkshopPreviewWorkerActionCheckpoint {
  return Object.freeze({
    sessionEpoch: source.sessionEpoch,
    readOnly: source.readOnly,
    snapshot: source.snapshot,
    hasImportedCard: source.hasImportedCard,
    baseline: source.baseline,
    binding: source.binding,
    recognition: source.recognition,
    evidenceClosure: source.evidenceClosure,
    actualState: source.actualState,
    proposalState: source.proposalState,
    packageContent: Object.freeze([...source.packageContent]),
    packageIntentState: source.packageIntents.capture(),
    undo: Object.freeze([...source.undo]),
    actualReleases: Object.freeze([...source.actualReleases]),
    replacements: source.replacements,
    replacementView: source.replacementView,
    lastStableProjection: source.lastStableProjection,
  });
}

export function restoreWorkshopPreviewWorkerCheckpointCollections(
  checkpoint: WorkshopPreviewWorkerActionCheckpoint,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    packageIntents: WorkshopPreviewPackageIntentCoordinator;
    undo: WorkshopPreviewWorkerUndo[];
    actualReleases: Map<string, string>;
  }>,
): void {
  target.packageContent.clear();
  checkpoint.packageContent.forEach(([key, state]) => {
    target.packageContent.set(key, state);
  });
  target.packageIntents.restore(checkpoint.packageIntentState);
  target.undo.length = 0;
  target.undo.push(...checkpoint.undo);
  target.actualReleases.clear();
  checkpoint.actualReleases.forEach(([packageId, version]) => {
    target.actualReleases.set(packageId, version);
  });
}
