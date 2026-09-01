import type {
  WorkshopTavernObservableEntryV2,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import type { LocalJsonObject } from './bounded-json';

const worldbookPosition = Object.freeze({
  before_character_definition: 0,
  after_character_definition: 1,
  before_author_note: 2,
  after_author_note: 3,
  at_depth: 4,
  before_example_messages: 5,
  after_example_messages: 6,
  outlet: 7,
} as const);

const worldbookRole = Object.freeze({
  system: 0,
  user: 1,
  assistant: 2,
} as const);

const secondaryLogic = Object.freeze({
  and_any: 0,
  not_all: 1,
  not_any: 2,
  and_all: 3,
} as const);

function toRegexPlacements(
  source: Extract<
    WorkshopTavernObservableEntryV2,
    { kind: 'regex' }
  >['content']['source'],
): number[] {
  const placements: number[] = [];
  if (source.userInput) placements.push(1);
  if (source.aiOutput) placements.push(2);
  if (source.slashCommand) placements.push(3);
  if (source.worldInfo) placements.push(5);
  if (source.reasoning) placements.push(6);
  return placements;
}

function toDymodRecursionDelay(value: number | null): boolean | number {
  if (value === null) return false;
  return value === 1 ? true : value;
}

/**
 * Projects the normalized Tavern API back into the legacy DYM body used by
 * the package-content workspace. Values that Tavern cannot round-trip use one
 * canonical representation, so host-assigned locators never look like edits.
 */
export function projectWorkshopTavernObservableToCompatibilityContentV1(
  observable: WorkshopTavernObservableEntryV2,
): LocalJsonObject {
  if (observable.kind === 'regex') {
    const content = observable.content;
    return {
      runOnEdit: content.runOnEdit,
      findRegex: content.findRegex,
      trimStrings: [...content.trimStrings],
      replaceString: content.replaceString,
      placement: toRegexPlacements(content.source),
      substituteRegex: content.substituteRegex,
      minDepth: content.minDepth,
      maxDepth: content.maxDepth,
      markdownOnly: content.destination.display,
      promptOnly: content.destination.prompt,
    };
  }

  const content = observable.content;
  const position = worldbookPosition[content.position.type];
  return {
    keys: [...content.strategy.keys],
    secondary_keys: [...content.strategy.keysSecondary.keys],
    content: content.content,
    constant: content.strategy.type === 'constant',
    selective: content.strategy.type === 'selective',
    insertion_order: content.position.order,
    position: position === 0 ? 'before_char' : 'after_char',
    use_regex: true,
    extensions: {
      position,
      exclude_recursion: content.recursion.preventIncoming,
      // The normalized API intentionally excludes uid/display_index identity.
      display_index: 0,
      probability: content.probability,
      useProbability: true,
      depth: content.position.depth,
      selectiveLogic: secondaryLogic[content.strategy.keysSecondary.logic],
      outlet_name: content.outletName,
      group: content.group,
      group_override: content.groupOverride,
      group_weight: content.groupWeight,
      prevent_recursion: content.recursion.preventOutgoing,
      delay_until_recursion: toDymodRecursionDelay(
        content.recursion.delayUntil,
      ),
      scan_depth: content.strategy.scanDepth === 'same_as_global'
        ? null
        : content.strategy.scanDepth,
      match_whole_words: content.matchWholeWords,
      use_group_scoring: content.useGroupScoring === 'same_as_global'
        ? false
        : content.useGroupScoring,
      case_sensitive: content.caseSensitive,
      automation_id: content.automationId,
      role: worldbookRole[content.position.role],
      vectorized: content.strategy.type === 'vectorized',
      sticky: content.effect.sticky,
      cooldown: content.effect.cooldown,
      delay: content.effect.delay,
      match_persona_description: content.matchPersonaDescription,
      match_character_description: content.matchCharacterDescription,
      match_character_personality: content.matchCharacterPersonality,
      match_character_depth_prompt: content.matchCharacterDepthPrompt,
      match_scenario: content.matchScenario,
      match_creator_notes: content.matchCreatorNotes,
      triggers: [...content.triggers],
      ignore_budget: content.ignoreBudget,
    },
  };
}
