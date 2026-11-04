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

/** Entry kinds the Editor edits field by field; Regex/script entries are resources. */
export type EditorEntityKind = 'worldbook' | 'character';

type EditorEntryOf<Kind extends EditorEntityKind> = Extract<WorkshopDraftEntry, { type: Kind }>;

/** A Worldbook or Character entry with its inline body. */
export type EditorEntityEntry = EditorEntryOf<EditorEntityKind>;

type EntryMessageKey = keyof typeof messages['en'];

/** The images of a Worldbook or Character entry, which the entity image editor edits. */
export type EditorEntityImages = DraftWorldbookEntityV1['images'];

/** What every entry form receives from the entry editor. */
export type EditorEntryFormProps<Kind extends EditorEntityKind> = Readonly<{
  entry: EditorEntryOf<Kind>;
  update: (entry: EditorEntityEntry) => void;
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

/** What the workspace shows of every entry kind. */
type EditorEntryKindPresentation = Readonly<{
  typeLabel(locale: Locale): string;
  /** Title of the workspace order group the kind's entries are sorted in. */
  orderGroupTitle: EntryMessageKey;
}>;

/** A Regex/script entry kind: its content changes only by replacing its resource. */
export type EditorResourceEntryForm = EditorEntryKindPresentation & Readonly<{
  /** Why the entry has no conversion action. */
  conversionNote: EntryMessageKey;
}>;

/** What the entry editor and workspace show differently per edited entry kind. */
export type EditorEntryForm<Kind extends EditorEntityKind> = EditorEntryKindPresentation & Readonly<{
  /** Example name in the new-entry field. */
  namePlaceholder: EntryMessageKey;
  Action: ComponentType<EditorEntryActionProps>;
  Fields: ComponentType<EditorEntryFormProps<Kind>>;
  /** Whether an editable entry shows the character-pool dependency notice. */
  showsDependencyNotice?(entry: EditorEntryOf<Kind>): boolean;
  /** The form element of a body path, for issue navigation. */
  fieldId(entry: EditorEntryOf<Kind>, idPrefix: string, contentPath: readonly string[]): string | null;
}>;
