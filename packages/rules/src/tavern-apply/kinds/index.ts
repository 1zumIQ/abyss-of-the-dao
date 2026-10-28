import type { RulesTavernApplyKind, SignedMarkerKind } from './behavior';
import { regexTavernApplyKind } from './regex';
import { worldbookTavernApplyKind } from './worldbook';

type RulesTavernApplyKinds = { readonly [Kind in SignedMarkerKind]: RulesTavernApplyKind<Kind> };

/** Per-kind marker source resolution of the Tavern apply rules. */
const RULES_TAVERN_APPLY_KINDS = {
  worldbook: worldbookTavernApplyKind,
  character: worldbookTavernApplyKind,
  regex: regexTavernApplyKind,
} satisfies RulesTavernApplyKinds;

export function rulesTavernApplyKind<Kind extends SignedMarkerKind>(kind: Kind): RulesTavernApplyKind<Kind> {
  const kinds: RulesTavernApplyKinds = RULES_TAVERN_APPLY_KINDS;
  return kinds[kind];
}
