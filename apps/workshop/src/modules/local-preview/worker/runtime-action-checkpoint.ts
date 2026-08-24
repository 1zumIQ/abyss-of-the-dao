import type {
  HydratedReleaseDocumentClosureV1,
} from '@/modules/local-preview/domain/release-document-closure';
import type {
  InstalledPackageRecognitionV1,
} from '@/modules/local-preview/domain/installed-package-recognition';
import type {
  LocalCardManifestBindingV1,
} from '@/modules/local-preview/domain/card-manifest-binding';
import type {
  LocalPreviewActualStateV1,
} from '@/modules/local-preview/domain/actual-state';
import type {
  LocalPreviewPackageContentStateV1,
} from '@/modules/local-preview/domain/package-release-content';
import type {
  LocalPreviewProposalStateV1,
} from '@/modules/local-preview/domain/proposal';
import type {
  LocalSnapshotV1,
} from '@/modules/local-preview/domain/local-snapshot';
import type {
  LocalPreviewProjectionV3,
} from '@/modules/local-preview/ui/view-model';

import {
  type WorkshopPreviewPackageIntentCheckpoint,
  type WorkshopPreviewPackageIntentCoordinator,
  type WorkshopPreviewPackageIntentUndo,
} from './runtime-package-intents';

export type WorkshopPreviewProposalUndo = Readonly<{
  kind: 'proposal';
  previousClosure: HydratedReleaseDocumentClosureV1 | null;
  previousPackageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  intent: WorkshopPreviewPackageIntentUndo | null;
}>;

export type WorkshopPreviewDirectIntentUndo =
  WorkshopPreviewPackageIntentUndo & Readonly<{
    kind: 'direct-intent';
  }>;

export type WorkshopPreviewPackageContentUndo = Readonly<{
  kind: 'package-content';
  key: string;
  previousPackageContent: LocalPreviewPackageContentStateV1;
}>;

export type WorkshopPreviewWorkerUndo =
  | WorkshopPreviewProposalUndo
  | WorkshopPreviewDirectIntentUndo
  | WorkshopPreviewPackageContentUndo;

export type WorkshopPreviewWorkerActionCheckpoint = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  actualClosure: HydratedReleaseDocumentClosureV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: readonly (
    readonly [string, LocalPreviewPackageContentStateV1]
  )[];
  packageIntentState: WorkshopPreviewPackageIntentCheckpoint;
  undo: readonly WorkshopPreviewWorkerUndo[];
  actualReleases: readonly (readonly [string, string])[];
  proposedReleases: readonly (readonly [string, string | null])[];
  lastStableProjection: LocalPreviewProjectionV3;
}>;

export type WorkshopPreviewWorkerCheckpointSource = Readonly<{
  sessionEpoch: number;
  readOnly: boolean;
  snapshot: LocalSnapshotV1 | null;
  hasImportedCard: boolean;
  binding: LocalCardManifestBindingV1 | null;
  recognition: InstalledPackageRecognitionV1 | null;
  actualClosure: HydratedReleaseDocumentClosureV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  actualState: LocalPreviewActualStateV1 | null;
  proposalState: LocalPreviewProposalStateV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentStateV1>;
  packageIntents: WorkshopPreviewPackageIntentCoordinator;
  undo: readonly WorkshopPreviewWorkerUndo[];
  actualReleases: ReadonlyMap<string, string>;
  proposedReleases: ReadonlyMap<string, string | null>;
  lastStableProjection: LocalPreviewProjectionV3;
}>;

export function createWorkshopPreviewWorkerActionCheckpoint(
  source: WorkshopPreviewWorkerCheckpointSource,
): WorkshopPreviewWorkerActionCheckpoint {
  return Object.freeze({
    sessionEpoch: source.sessionEpoch,
    readOnly: source.readOnly,
    snapshot: source.snapshot,
    hasImportedCard: source.hasImportedCard,
    binding: source.binding,
    recognition: source.recognition,
    actualClosure: source.actualClosure,
    closure: source.closure,
    actualState: source.actualState,
    proposalState: source.proposalState,
    packageContent: Object.freeze([...source.packageContent]),
    packageIntentState: source.packageIntents.capture(),
    undo: Object.freeze([...source.undo]),
    actualReleases: Object.freeze([...source.actualReleases]),
    proposedReleases: Object.freeze([...source.proposedReleases]),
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
    proposedReleases: Map<string, string | null>;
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
  target.proposedReleases.clear();
  checkpoint.proposedReleases.forEach(([packageId, version]) => {
    target.proposedReleases.set(packageId, version);
  });
}
