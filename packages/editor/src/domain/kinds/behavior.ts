import type { z } from 'zod';

import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';

import type { EditorImportCandidate as ImportCandidate } from './import-candidates';

export type DraftEntryIdentityFactory = Readonly<{
  entryId: () => string;
  regexId: () => string;
}>;

/** An addition of one kind: the entries whose body the Editor creates, imports and derives. */
type EditorDraftEntry<Kind extends WorkshopEntryKind> = Extract<WorkshopDraftAddedEntry, { type: Kind }>;

type EditorImportCandidate<Kind extends WorkshopEntryKind> = Extract<ImportCandidate, { type: Kind }>;

export type EditorEntryCreation = Readonly<{
  current: ReadonlyAuthoringDraftData;
  label: string;
  identities: DraftEntryIdentityFactory;
}>;

type EditorEntryImport = Readonly<{
  /** Local IDs already taken in the Draft; Worldbook numbers and Regex UUIDs never collide. */
  usedLocalIds: Set<number | string>;
  identities: DraftEntryIdentityFactory;
}>;

/** An entry list shows at most this many code points of a label, so long Regex and script names stay bounded. */
export const ENTRY_LIST_LABEL_LENGTH = 120;

/** What the Editor does differently per entry kind. */
export type EditorEntryKind<Kind extends WorkshopEntryKind> = Readonly<{
  /** Entries of this kind are created and edited only while script editing is open. */
  requiresScriptEditing: boolean;
  /** Agent-facing note added to the WebMCP description of this kind's ordering. */
  reorderNote?: string;
  /** Maximum length of the name the author gives a new entry. */
  labelMaxLength: number;
  /** The new-entry template; resource kinds are created from an uploaded resource instead. */
  create?(creation: EditorEntryCreation): EditorDraftEntry<Kind>;
  /**
   * The Draft entry for a Tavern JSON candidate; Tavern JSON yields no other
   * kinds. Resource kinds become resources instead.
   */
  importCandidate?(
    candidate: EditorImportCandidate<Kind>,
    context: EditorEntryImport,
  ): EditorDraftEntry<Kind>;
  /** The candidate as a Draft entry with its source identity, for the import's size and publication checks. */
  importedEntry?(candidate: EditorImportCandidate<Kind>): EditorDraftEntry<Kind>;
  /** The imported entry the publication check reads, with Tavern compatibility values adapted. */
  importPublicationEntry?(entry: EditorDraftEntry<Kind>): EditorDraftEntry<Kind>;
  /** The Tavern JSON field path of a publication finding at a body path of the imported entry. */
  importSourcePath?(contentPath: readonly (string | number)[]): readonly (string | number)[];
  /**
   * The platform-managed local ID and the label of an entry summary, and the
   * paths the SQL read projection reads them from (null: no local ID).
   */
  summary: Readonly<{
    localId: z.ZodType<number | string | null>;
    label: z.ZodType<string>;
    localIdPath: readonly string[] | null;
    labelPath: readonly string[];
  }>;
  /** Fields the Editor derives from other fields, such as a character's name keyword. */
  withDerivedFields?(entry: EditorDraftEntry<Kind>): EditorDraftEntry<Kind>;
}>;
