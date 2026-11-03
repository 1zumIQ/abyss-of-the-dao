import type { RulesTavernKind, RulesTavernProjection } from './behavior';
import { regexTavernProjection } from './regex';
import { worldbookTavernProjection } from './worldbook';

type RulesTavernProjections = { readonly [Kind in RulesTavernKind]: RulesTavernProjection<Kind> };

/** Per-kind Tavern projection preparation and installability. */
const RULES_TAVERN_PROJECTIONS = {
  worldbook: worldbookTavernProjection('worldbook'),
  character: worldbookTavernProjection('character'),
  regex: regexTavernProjection,
} satisfies RulesTavernProjections;

export function rulesTavernProjection<Kind extends RulesTavernKind>(kind: Kind): RulesTavernProjection<Kind> {
  const kinds: RulesTavernProjections = RULES_TAVERN_PROJECTIONS;
  return kinds[kind];
}
