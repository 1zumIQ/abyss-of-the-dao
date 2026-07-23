import {
  workshopTavernRegexSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  type WorkshopTavernRegexV1,
  type WorkshopTavernWorldbookEntryV1,
} from '../workshop-tavern';
import {
  workshopDymodRegexEntrySchemaV1,
  workshopDymodWorldbookEntrySchemaV1,
  type WorkshopDymodRegexEntryV1,
  type WorkshopDymodWorldbookEntryV1,
} from './contracts';

const positionByLocalValue = Object.freeze([
  'before_character_definition',
  'after_character_definition',
  'before_author_note',
  'after_author_note',
  'at_depth',
  'before_example_messages',
  'after_example_messages',
  'outlet',
] as const);
const roleByLocalValue = Object.freeze([
  'system',
  'user',
  'assistant',
] as const);
const logicByLocalValue = Object.freeze([
  'and_any',
  'not_all',
  'not_any',
  'and_all',
] as const);

function incompatible(): never {
  throw new TypeError(
    'Workshop entry uses settings unavailable in the supported Tavern API',
  );
}

function positive(value: number | null): number | null {
  return typeof value === 'number' && value > 0 ? value : null;
}

function recursionDelay(
  value: boolean | number,
): number | null {
  if (value === false) return null;
  if (value === true) return 1;
  return value;
}

/**
 * JS-Slash-Runner 4.8.14 exposes a normalized Worldbook writer that cannot
 * represent every field in the lossless DYM V1 source model. Refuse values
 * whose behavior would otherwise be silently discarded.
 */
export function assertWorkshopDymodWorldbookTavernProjectable(
  rawSource: WorkshopDymodWorldbookEntryV1,
): void {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const extensions = source.extensions;
  if (
    extensions.position === 7
    || extensions.display_index !== 0
    || extensions.outlet_name !== ''
    || extensions.group !== ''
    || extensions.group_override
    || extensions.group_weight !== 100
    || extensions.match_whole_words !== null
    || extensions.use_group_scoring
    || extensions.case_sensitive !== null
    || extensions.automation_id !== ''
    || extensions.match_persona_description
    || extensions.match_character_description
    || extensions.match_character_personality
    || extensions.match_character_depth_prompt
    || extensions.match_scenario
    || extensions.match_creator_notes
    || extensions.triggers.length !== 0
    || extensions.ignore_budget
  ) {
    incompatible();
  }
}

export function assertWorkshopDymodRegexTavernProjectable(
  rawSource: WorkshopDymodRegexEntryV1,
): void {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  if (source.substituteRegex !== 0) incompatible();
}

export function projectWorkshopDymodWorldbookToTavernV1(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  assertWorkshopDymodWorldbookTavernProjectable(source);
  const position = positionByLocalValue[source.extensions.position];
  const role = roleByLocalValue[source.extensions.role];
  const logic = logicByLocalValue[source.extensions.selectiveLogic];
  if (!position || !role || !logic) incompatible();
  const projected = workshopTavernWorldbookEntrySchemaV1.omit({ uid: true })
    .parse({
      name: marker,
      enabled,
      strategy: {
        type: source.extensions.vectorized
          ? 'vectorized'
          : source.constant
            ? 'constant'
            : 'selective',
        keys: [...source.keys],
        keysSecondary: {
          logic,
          keys: [...source.secondary_keys],
        },
        scanDepth: source.extensions.scan_depth ?? 'same_as_global',
      },
      position: {
        type: position,
        role,
        depth: source.extensions.depth,
        order: source.insertion_order,
      },
      content: source.content,
      probability: source.extensions.useProbability
        ? source.extensions.probability
        : 100,
      recursion: {
        preventIncoming: source.extensions.exclude_recursion,
        preventOutgoing: source.extensions.prevent_recursion,
        delayUntil: recursionDelay(source.extensions.delay_until_recursion),
      },
      effect: {
        sticky: positive(source.extensions.sticky),
        cooldown: positive(source.extensions.cooldown),
        delay: positive(source.extensions.delay),
      },
    });
  return projected;
}

export function projectWorkshopDymodRegexToTavernV1(
  rawSource: WorkshopDymodRegexEntryV1,
  marker: string,
  id: string,
  enabled: boolean,
): WorkshopTavernRegexV1 {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  assertWorkshopDymodRegexTavernProjectable(source);
  return workshopTavernRegexSchemaV1.parse({
    id,
    scriptName: marker,
    enabled,
    findRegex: source.findRegex,
    replaceString: source.replaceString,
    trimStrings: [...source.trimStrings],
    source: {
      userInput: source.placement.includes(1),
      aiOutput: source.placement.includes(2),
      slashCommand: source.placement.includes(3),
      worldInfo: source.placement.includes(5),
      reasoning: source.placement.includes(6),
    },
    destination: {
      display: source.markdownOnly,
      prompt: source.promptOnly,
    },
    runOnEdit: source.runOnEdit,
    minDepth: source.minDepth,
    maxDepth: source.maxDepth,
  });
}
