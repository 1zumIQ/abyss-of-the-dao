import type { ComponentType, ReactNode, RefObject } from 'react';
import type { Locale } from '@daoyuan/i18n/core';
import type { WorkshopDraftAddedEntry, WorkshopPatchedEntryContent } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';

import type { InclusionGroups, WorldbookFieldsHandle } from './EntryFields';
import type { messages } from '../messages';

/**
 * An entity body the Editor edits field by field: an addition, or the edited
 * form of a replacement (its target after the patch). Regex/script entries are
 * resources.
 */
export type EditorFormEntry = {
  [K in WorkshopEntityEntryKind]: { type: K; operation: 'add'; content: WorkshopPatchedEntryContent<K, 'draft'> }
}[WorkshopEntityEntryKind];
type EditorEntryOf<Kind extends WorkshopEntityEntryKind> = Extract<EditorFormEntry, { type: Kind }>;

/** A Worldbook or Character entry with its inline body. */
export type EditorEntityEntry = Extract<WorkshopDraftAddedEntry, { type: WorkshopEntityEntryKind }>;

type EntryMessageKey = keyof typeof messages['en'];

/** The images of a Worldbook or Character entry, which the entity image editor edits. */
export type EditorEntityImages = EditorFormEntry['content']['images'];

/** What every entry form receives from the entry editor. */
export type EditorEntryFormProps<Entry extends EditorFormEntry> = Readonly<{
  entry: Entry;
  update: (entry: Entry) => void;
  onNameBlur?: () => void;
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
  /**
   * Locks the fields that identify the entry: a replacement edits another
   * owner's entry, whose name and lookup comment stay its own.
   */
  identityLocked?: boolean;
  /** The Draft's inclusion groups, for the Group menu and member count; omitted, only this entry's group shows. */
  inclusionGroups?: InclusionGroups;
}>;

/** The entry editor's header action: a conversion, or why there is none. */
type EditorEntryActionProps = Readonly<{
  editable: boolean;
  pending: 'delete' | 'convert' | null;
  /** Starts the conversion; the editor settles its outcome. */
  convert: (targetType: WorkshopEntityEntryKind) => void;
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
export type EditorEntryForm<Kind extends WorkshopEntityEntryKind> = EditorEntryKindPresentation & Readonly<{
  /** Example name in the new-entry field. */
  namePlaceholder: EntryMessageKey;
  Action: ComponentType<EditorEntryActionProps>;
  Fields<Entry extends EditorEntryOf<Kind>>(props: EditorEntryFormProps<Entry>): ReactNode;
  /** Whether an editable entry shows the character-pool dependency notice. */
  showsDependencyNotice?(entry: EditorEntryOf<Kind>): boolean;
  /** The form element of a body path, for issue navigation. */
  fieldId(entry: EditorEntryOf<Kind>, idPrefix: string, contentPath: readonly string[]): string | null;
}>;
