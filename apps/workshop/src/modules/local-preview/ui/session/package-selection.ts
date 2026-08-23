import type {
  LocalPreviewPackageSelectionViewModelV1,
} from '@/modules/local-preview/ui/view-model';
import type {
  WorkshopPreviewWorkerViewState,
} from '@/modules/local-preview/worker/protocol';

export type WorkshopPreviewPackageSelection = Readonly<{
  actualVersion: string | null;
  proposedVersion: string | null;
  actual: boolean;
  proposed: boolean;
  hardPinned: boolean;
  intent: LocalPreviewPackageSelectionViewModelV1['intent'];
  unsupportedCard: boolean;
}>;

const EMPTY_PACKAGE_SELECTION: WorkshopPreviewPackageSelection = Object.freeze({
  actualVersion: null,
  proposedVersion: null,
  actual: false,
  proposed: false,
  hardPinned: false,
  intent: null,
  unsupportedCard: false,
});

const UNSUPPORTED_EMPTY_PACKAGE_SELECTION: WorkshopPreviewPackageSelection =
  Object.freeze({
    ...EMPTY_PACKAGE_SELECTION,
    unsupportedCard: true,
  });

export function emptyWorkshopPreviewPackageSelection(
  unsupportedCard: boolean,
): WorkshopPreviewPackageSelection {
  return unsupportedCard
    ? UNSUPPORTED_EMPTY_PACKAGE_SELECTION
    : EMPTY_PACKAGE_SELECTION;
}

export function createWorkshopPreviewPackageSelection(
  selection: LocalPreviewPackageSelectionViewModelV1,
  unsupportedCard: boolean,
): WorkshopPreviewPackageSelection {
  return Object.freeze({
    actualVersion: selection.actualVersion,
    proposedVersion: selection.proposedVersion,
    actual: selection.actual,
    proposed: selection.proposed,
    hardPinned: selection.hardPinned,
    intent: selection.intent,
    unsupportedCard,
  });
}

export function equalWorkshopPreviewPackageSelection(
  left: WorkshopPreviewPackageSelection,
  right: WorkshopPreviewPackageSelection,
): boolean {
  return left.actualVersion === right.actualVersion
    && left.proposedVersion === right.proposedVersion
    && left.actual === right.actual
    && left.proposed === right.proposed
    && left.hardPinned === right.hardPinned
    && left.unsupportedCard === right.unsupportedCard
    && left.intent?.operation === right.intent?.operation
    && left.intent?.version === right.intent?.version;
}

export function selectWorkshopPreviewPackageSelection(
  state: WorkshopPreviewWorkerViewState,
  packageId: string,
): WorkshopPreviewPackageSelection {
  const unsupportedCard = state.card?.status === 'unsupported-card';
  const selection = state.projection.packages.find((candidate) => (
    candidate.packageId === packageId
  ));
  return selection
    ? createWorkshopPreviewPackageSelection(selection, unsupportedCard)
    : emptyWorkshopPreviewPackageSelection(unsupportedCard);
}
