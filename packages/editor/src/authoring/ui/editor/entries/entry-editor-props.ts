import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryReadModel,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';

import type { EntryImageUpload } from './kinds/behavior';

export interface EntryEditorProps {
  initialOwnerVersion?: string;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  closeAllRecursionPending?: boolean;
  editable: boolean;
  focusPointer: string | null;
  initial: WorkshopAuthoringEntryReadModel;
  onCloseAllRecursion?: () => void | Promise<void>;
  onDeleted?: (entryId: string) => void;
  onEntryCollectionMutationPendingChange?: (pending: boolean) => void;
  onUploadImage: EntryImageUpload;
  textPosition: EditorTextPosition | null;
  variant?: WorkshopAuthoringMode;
  /** Opens the entry above this one in the list; the header's step button is disabled without it. */
  onPrevious?: () => void;
  /** Opens the entry below this one in the list. */
  onNext?: () => void;
  /** The entry's number in the list, shown as a `#n` badge when given. */
  listNumber?: number;
}
