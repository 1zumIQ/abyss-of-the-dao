import {
  workshopTavernSnapshotSchemaV1,
  type WorkshopTavernRegexV1,
  type WorkshopTavernSnapshotV1,
  type WorkshopTavernWorldbookEntryV1,
} from '@daoyuan/catalog/embed/protocol';

import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@/modules/local-preview/domain';

const textEncoder = new TextEncoder();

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

function toLocalWorldbookEntry(
  entry: WorkshopTavernWorldbookEntryV1,
): Readonly<Record<string, unknown>> {
  const position = worldbookPosition[entry.position.type];
  return Object.freeze({
    id: entry.uid,
    keys: [...entry.strategy.keys],
    secondary_keys: [...entry.strategy.keysSecondary.keys],
    comment: entry.name,
    content: entry.content,
    constant: entry.strategy.type === 'constant',
    selective: entry.strategy.type === 'selective',
    insertion_order: entry.position.order,
    enabled: entry.enabled,
    position: position === 0 ? 'before_char' : 'after_char',
    use_regex: true,
    extensions: Object.freeze({
      position,
      exclude_recursion: entry.recursion.preventIncoming,
      display_index: entry.uid,
      probability: entry.probability,
      useProbability: entry.probability < 100,
      depth: entry.position.depth,
      selectiveLogic: secondaryLogic[entry.strategy.keysSecondary.logic],
      outlet_name: entry.position.type === 'outlet' ? entry.name : '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: entry.recursion.preventOutgoing,
      delay_until_recursion: entry.recursion.delayUntil ?? false,
      scan_depth: entry.strategy.scanDepth === 'same_as_global'
        ? null
        : entry.strategy.scanDepth,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: worldbookRole[entry.position.role],
      vectorized: entry.strategy.type === 'vectorized',
      sticky: entry.effect.sticky,
      cooldown: entry.effect.cooldown,
      delay: entry.effect.delay,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    }),
  });
}

function toRegexPlacements(
  regex: WorkshopTavernRegexV1,
): readonly number[] {
  const placements: number[] = [];
  if (regex.source.userInput) placements.push(1);
  if (regex.source.aiOutput) placements.push(2);
  if (regex.source.slashCommand) placements.push(3);
  if (regex.source.worldInfo) placements.push(5);
  if (regex.source.reasoning) placements.push(6);
  return Object.freeze(placements);
}

function toLocalRegex(
  regex: WorkshopTavernRegexV1,
): Readonly<Record<string, unknown>> {
  return Object.freeze({
    id: regex.id,
    scriptName: regex.scriptName,
    disabled: !regex.enabled,
    runOnEdit: regex.runOnEdit,
    findRegex: regex.findRegex,
    trimStrings: [...regex.trimStrings],
    replaceString: regex.replaceString,
    placement: toRegexPlacements(regex),
    substituteRegex: 0,
    minDepth: regex.minDepth,
    maxDepth: regex.maxDepth,
    markdownOnly: regex.destination.display && !regex.destination.prompt,
    promptOnly: regex.destination.prompt && !regex.destination.display,
  });
}

/**
 * Adapts the bounded controller projection to the existing V1 Worker input.
 * The resulting bytes remain inside the current iframe/Worker session.
 */
export function encodeWorkshopTavernSnapshotForLocalPreview(
  input: unknown,
): Uint8Array {
  const snapshot: WorkshopTavernSnapshotV1 =
    workshopTavernSnapshotSchemaV1.parse(input);
  const bytes = textEncoder.encode(JSON.stringify({
    data: {
      name: snapshot.cardName,
      character_book: {
        entries: snapshot.worldbookEntries.map(({ entry }) => (
          toLocalWorldbookEntry(entry)
        )),
      },
      extensions: {
        regex_scripts: snapshot.regexes.map(({ regex }) => toLocalRegex(regex)),
      },
    },
  }));
  if (bytes.byteLength > LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes) {
    throw new TypeError('Tavern snapshot exceeds the V1 local preview byte limit');
  }
  return bytes;
}
