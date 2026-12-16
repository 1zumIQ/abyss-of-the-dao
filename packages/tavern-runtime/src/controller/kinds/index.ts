import type { TavernRuntimeEntryKind, TavernRuntimeKind } from './behavior';
import { characterTavernRuntimeKind } from './character';
import { regexTavernRuntimeKind } from './regex';
import { scriptTavernRuntimeKind } from './script';
import { worldbookTavernRuntimeKind } from './worldbook';

export { ledgerWorldbookEntry } from './entity';
export { ledgerRegexEntry } from './regex';
export { ledgerScriptEntry } from './script';
export type {
  TavernRuntimeKind,
  SourceMaterialization,
  TargetMaterialization,
  VerifiedEvidence,
} from './behavior';

type TavernRuntimeEntryKinds = { readonly [Kind in TavernRuntimeKind]: TavernRuntimeEntryKind<Kind> };

/** Per-kind plan source and target materialization. */
const TAVERN_RUNTIME_ENTRY_KINDS = {
  worldbook: worldbookTavernRuntimeKind,
  character: characterTavernRuntimeKind,
  regex: regexTavernRuntimeKind,
  script: scriptTavernRuntimeKind,
} satisfies TavernRuntimeEntryKinds;

export function tavernRuntimeEntryKind<Kind extends TavernRuntimeKind>(
  kind: Kind,
): TavernRuntimeEntryKind<Kind> {
  const kinds: TavernRuntimeEntryKinds = TAVERN_RUNTIME_ENTRY_KINDS;
  return kinds[kind];
}
