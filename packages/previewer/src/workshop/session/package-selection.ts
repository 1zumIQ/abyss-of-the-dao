import { samePackageIntent } from '@daoyuan/previewer/domain/package-intent';
import type {
  LocalPreviewPackageSelectionViewModelV1,
} from '@daoyuan/previewer/view-model';

export type WorkshopPreviewPackageSelection = Omit<LocalPreviewPackageSelectionViewModelV1, 'packageId'> & Readonly<{
  unsupportedCard: boolean;
  /** Undefined outside an exact card. Null means the graph found no compatible update. */
  availableUpdateVersion?: string | null;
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
  availableUpdateVersion?: string | null,
): WorkshopPreviewPackageSelection {
  const { packageId: _packageId, ...state } = selection;
  return Object.freeze({ ...state, unsupportedCard, availableUpdateVersion });
}

export function equalWorkshopPreviewPackageSelection(
  left: WorkshopPreviewPackageSelection,
  right: WorkshopPreviewPackageSelection,
): boolean {
  return left.actualVersion === right.actualVersion
    && left.availableUpdateVersion === right.availableUpdateVersion
    && left.proposedVersion === right.proposedVersion
    && left.actual === right.actual
    && left.proposed === right.proposed
    && left.hardPinned === right.hardPinned
    && left.unsupportedCard === right.unsupportedCard
    && samePackageIntent(left.intent, right.intent);
}

