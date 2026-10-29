import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { RulesEntryKind } from './behavior';
import { characterRulesKind } from './character';
import { regexRulesKind } from './regex';
import { scriptRulesKind } from './script';
import { worldbookRulesKind } from './worldbook';

export type { AuthoringEntryFinding, RulesEntryKind } from './behavior';
export { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from './entity';
export {
  tavernHelperScriptModule,
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  type ScriptCodeFindingCode,
  type TavernHelperScriptModule,
} from './script-code';

type RulesEntryKinds = { readonly [Kind in WorkshopEntryKind]: RulesEntryKind<Kind> };

/** Per-kind content validation, installability and publication constraints. */
const RULES_ENTRY_KINDS = {
  worldbook: worldbookRulesKind,
  character: characterRulesKind,
  regex: regexRulesKind,
  script: scriptRulesKind,
} satisfies RulesEntryKinds;

export function rulesEntryKind<Kind extends WorkshopEntryKind>(kind: Kind): RulesEntryKind<Kind> {
  const kinds: RulesEntryKinds = RULES_ENTRY_KINDS;
  return kinds[kind];
}
