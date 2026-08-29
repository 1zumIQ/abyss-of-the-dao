import {
  workshopTavernRegexSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  createWorkshopTavernObservableEntryV1,
  type WorkshopTavernObservableEntryV1,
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
const workshopDymodWorldbookObservableSourceSchemaV1 =
  workshopDymodWorldbookEntrySchemaV1.strip();
const workshopDymodRegexObservableSourceSchemaV1 =
  workshopDymodRegexEntrySchemaV1.strip();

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

function projectWorldbookFields(
  source: WorkshopDymodWorldbookEntryV1,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid' | 'name' | 'enabled'> {
  const extensions = source.extensions;
  const position = positionByLocalValue[extensions.position];
  const role = roleByLocalValue[extensions.role];
  const logic = logicByLocalValue[extensions.selectiveLogic];
  if (!position || !role || !logic) incompatible();
  return workshopTavernWorldbookEntrySchemaV1.omit({
    uid: true,
    name: true,
    enabled: true,
  }).parse({
    strategy: {
      type: extensions.vectorized
        ? 'vectorized'
        : source.constant
          ? 'constant'
          : 'selective',
      keys: [...source.keys],
      keysSecondary: {
        logic,
        keys: [...source.secondary_keys],
      },
      scanDepth: extensions.scan_depth ?? 'same_as_global',
    },
    position: {
      type: position,
      role,
      depth: extensions.depth,
      order: source.insertion_order,
    },
    content: source.content,
    probability: extensions.useProbability
      ? extensions.probability
      : 100,
    recursion: {
      preventIncoming: extensions.exclude_recursion,
      preventOutgoing: extensions.prevent_recursion,
      delayUntil: recursionDelay(extensions.delay_until_recursion),
    },
    effect: {
      sticky: positive(extensions.sticky),
      cooldown: positive(extensions.cooldown),
      delay: positive(extensions.delay),
    },
  });
}

function projectRegexFields(
  source: WorkshopDymodRegexEntryV1,
): Omit<WorkshopTavernRegexV1, 'id' | 'scriptName' | 'enabled'> {
  return workshopTavernRegexSchemaV1.omit({
    id: true,
    scriptName: true,
    enabled: true,
  }).parse({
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

/**
 * Projects only behavior that the normalized Tavern reader can observe.
 * Source locators, labels, switches, and lossless-only source fields are
 * intentionally absent so this projection can be used as a stable identity.
 */
export function projectWorkshopDymodWorldbookObservableV1(
  rawSource: unknown,
): WorkshopTavernObservableEntryV1 {
  const source = workshopDymodWorldbookObservableSourceSchemaV1.parse(rawSource);
  return createWorkshopTavernObservableEntryV1({
    kind: 'worldbook',
    content: projectWorldbookFields(source),
  });
}

/**
 * The raw character reader exposes substitution mode, so it participates in
 * behavior identity even though the baseline package writer still supports 0.
 */
export function projectWorkshopDymodRegexObservableV1(
  rawSource: unknown,
): WorkshopTavernObservableEntryV1 {
  const source = workshopDymodRegexObservableSourceSchemaV1.parse(rawSource);
  return createWorkshopTavernObservableEntryV1({
    kind: 'regex',
    content: {
      ...projectRegexFields(source),
      substituteRegex: source.substituteRegex,
    },
  });
}

/**
 * JS-Slash-Runner 4.8.14 exposes a normalized Worldbook writer that cannot
 * represent every field in the lossless DYM V1 source model. ReleaseDocument
 * ordering already owns target order, so source-side display_index UI ordering
 * is intentionally omitted. Refuse values whose behavior would be discarded.
 */
export function assertWorkshopDymodWorldbookTavernProjectable(
  rawSource: WorkshopDymodWorldbookEntryV1,
): void {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const extensions = source.extensions;
  if (
    extensions.position === 7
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
  const projected = workshopTavernWorldbookEntrySchemaV1.omit({ uid: true })
    .parse({
      name: marker,
      enabled,
      ...projectWorldbookFields(source),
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
    ...projectRegexFields(source),
  });
}
