import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { EditorEntryKind } from './behavior';
import { characterEditorKind } from './character';
import { regexEditorKind } from './regex';
import { scriptEditorKind } from './script';
import { worldbookEditorKind } from './worldbook';

export type { DraftEntryIdentityFactory, EditorEntryKind } from './behavior';
export { quickCharacterEntry } from './character';
export {
  editorImportCandidateSchemaAt,
  regexImportCandidateSchemaV1,
  scriptImportCandidateSchemaV1,
  worldbookImportCandidateSchemaV1,
} from './import-candidates';
export { scriptWebMcpDraftEntrySchema } from './script';
export { deriveTavernWorldbookImportDisplayName } from './worldbook';

type EditorEntryKinds = { readonly [Kind in WorkshopEntryKind]: EditorEntryKind<Kind> };

/** Per-kind new-entry templates, Tavern JSON import adapters and availability. */
const EDITOR_ENTRY_KINDS = {
  worldbook: worldbookEditorKind,
  character: characterEditorKind,
  regex: regexEditorKind,
  script: scriptEditorKind,
} satisfies EditorEntryKinds;

export function editorEntryKind<Kind extends WorkshopEntryKind>(kind: Kind): EditorEntryKind<Kind> {
  const kinds: EditorEntryKinds = EDITOR_ENTRY_KINDS;
  return kinds[kind];
}
