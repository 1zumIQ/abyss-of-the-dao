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
  LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type {
  LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import type {
  LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import type {
  LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';

import type { WorkshopPreviewReplacementView, WorkshopPreviewReplacementSession } from './runtime-replacements';

import {
  type WorkshopPreviewPackageIntentCheckpoint,
  type WorkshopPreviewPackageIntentCoordinator,
  type WorkshopPreviewPackageIntentUndo,
} from './runtime-package-intents';

export type WorkshopPreviewProposalUndo = Readonly<{
  kind: 'proposal';
  previousCore: WorkshopPreviewReplacementSession['core'];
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

export type WorkshopPreviewWorkerActionCheckpoint = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  baseline: number;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  packageIntentState: WorkshopPreviewPackageIntentCheckpoint;
  undo: readonly WorkshopPreviewWorkerUndo[];
  actualReleases: ReadonlyMap<string, string>;
  replacements: WorkshopPreviewReplacementSession;
  replacementView: WorkshopPreviewReplacementView | null;
  lastStableProjection: LocalPreviewProjectionV1;
}>;

type WorkshopPreviewWorkerCheckpointSource = Omit<WorkshopPreviewWorkerActionCheckpoint,
  'packageContent' | 'packageIntentState'
> & Readonly<{
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: WorkshopPreviewPackageIntentCoordinator;
}>;

export function createWorkshopPreviewWorkerActionCheckpoint(
  source: WorkshopPreviewWorkerCheckpointSource,
): WorkshopPreviewWorkerActionCheckpoint {
  const { packageIntents, packageContent, ...state } = source;
  return Object.freeze({
    ...state,
    packageContent: Object.freeze([...packageContent]),
    packageIntentState: packageIntents.capture(),
    undo: Object.freeze([...source.undo]),
  });
}

export function restoreWorkshopPreviewWorkerCheckpointCollections(
  checkpoint: WorkshopPreviewWorkerActionCheckpoint,
  target: Readonly<{
    packageContent: Map<string, LocalPreviewPackageContentStateV1>;
    packageIntents: WorkshopPreviewPackageIntentCoordinator;
    undo: WorkshopPreviewWorkerUndo[];
  }>,
): void {
  target.packageContent.clear();
  checkpoint.packageContent.forEach(([key, state]) => {
    target.packageContent.set(key, state);
  });
  target.packageIntents.restore(checkpoint.packageIntentState);
  target.undo.length = 0;
  target.undo.push(...checkpoint.undo);
}
