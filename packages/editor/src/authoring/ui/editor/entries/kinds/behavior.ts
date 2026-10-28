import type { ComponentType, RefObject } from 'react';
import type { Locale } from '@daoyuan/i18n/core';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import type { DraftWorldbookEntityV1 } from '@daoyuan/domain/entry-content/draft-content';
import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';

import type { WorldbookFieldsHandle } from './EntryFields';
import type { messages } from '../messages';

type EditorEntryOf<Kind extends WorkshopDraftEntry['type']> = Extract<WorkshopDraftEntry, { type: Kind }>;

type EntryMessageKey = keyof typeof messages['en'];

/** The images of a Worldbook or Character entry, which the entity image editor edits. */
export type EditorEntityImages = DraftWorldbookEntityV1['images'];

/** What every entry form receives from the entry editor. */
export type EditorEntryFormProps<Kind extends WorkshopDraftEntry['type']> = Readonly<{
  entry: EditorEntryOf<Kind>;
  update: (entry: WorkshopDraftEntry) => void;
  flush: () => Promise<void>;
  editable: boolean;
  idPrefix: string;
  entryId: string;
  variant: WorkshopAuthoringMode;
  focusTargetId: string | null;
  textPosition: EditorTextPosition | null;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  onUploadImage: (file: File, onProgress: (percentage: number) => void) => Promise<string>;
  worldbookFieldsRef: RefObject<WorldbookFieldsHandle | null>;
}>;

/** The entry editor's header action: a conversion, or why there is none. */
type EditorEntryActionProps = Readonly<{
  editable: boolean;
  pending: 'delete' | 'convert' | null;
  convert: (targetType: 'worldbook' | 'character') => Promise<void>;
}>;

/** What the entry editor and workspace show differently per entry kind. */
export type EditorEntryForm<Kind extends WorkshopDraftEntry['type']> = Readonly<{
  typeLabel(locale: Locale): string;
  /** Example name in the new-entry field. */
  namePlaceholder: EntryMessageKey;
  /** Title of the workspace order group the kind's entries are sorted in. */
  orderGroupTitle: EntryMessageKey;
  Action: ComponentType<EditorEntryActionProps>;
  Fields: ComponentType<EditorEntryFormProps<Kind>>;
  /** Whether an editable entry shows the character-pool dependency notice. */
  showsDependencyNotice?(entry: EditorEntryOf<Kind>): boolean;
  /** The form element of a body path, for issue navigation. */
  fieldId(entry: EditorEntryOf<Kind>, idPrefix: string, contentPath: readonly string[]): string | null;
}>;
