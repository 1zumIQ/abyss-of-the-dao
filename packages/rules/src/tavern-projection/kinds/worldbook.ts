import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  observableWorkshopTavernWorldbookSecondaryKeys,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernWorldbookEntryV1,
} from '@daoyuan/domain/tavern';
import {
  worldbookEntrySchemaV1 as workshopDymodWorldbookEntrySchemaV1,
  type WorldbookEntryV1 as WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { RulesTavernProjection, WorldbookProjectionFacts } from './behavior';
import {
  finding,
  issueAt,
  sourceListPath,
  type WorkshopDymodTavernIncompatibilityFinding,
} from './support';

const worldbookFieldsSchemaV1 = workshopTavernWorldbookEntrySchemaV1.omit({ uid: true, name: true, enabled: true, });
const worldbookFieldsSchemaV2 = workshopTavernWorldbookEntrySchemaV2.omit({ uid: true, name: true, enabled: true, });

export { workshopDymodWorldbookEntrySchemaV1 };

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
export const workshopDymodWorldbookObservableSourceSchemaV1 =
  workshopDymodWorldbookEntrySchemaV1.strip();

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

function worldbookFieldsCandidate(
  source: WorkshopDymodWorldbookEntryV1,
  secondaryKeys: readonly string[],
) {
  const extensions = source.extensions;
  const position = positionByLocalValue[extensions.position];
  const role = roleByLocalValue[extensions.role];
  const logic = logicByLocalValue[extensions.selectiveLogic];
  if (!position || !role || !logic) {
    throw new TypeError('Workshop Worldbook projection invariant failed');
  }
  return {
    strategy: {
      type: extensions.vectorized
        ? 'vectorized'
        : source.constant
          ? 'constant'
          : 'selective',
      keys: [...source.keys],
      keysSecondary: {
        logic,
        keys: [...secondaryKeys],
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
  } as const;
}

export function projectWorldbookFieldsV1(
  source: WorkshopDymodWorldbookEntryV1,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid' | 'name' | 'enabled'> {
  return worldbookFieldsSchemaV1.parse(worldbookFieldsCandidate(source, source.secondary_keys));
}

function worldbookFieldsCandidateV2(
  source: WorkshopDymodWorldbookEntryV1,
) {
  const extensions = source.extensions;
  const strategyType = source.constant
    ? 'constant'
    : extensions.vectorized
      ? 'vectorized'
      : 'selective';
  const secondaryKeys = source.selective
    ? observableWorkshopTavernWorldbookSecondaryKeys(strategyType, source.secondary_keys)
    : [];
  const baseline = worldbookFieldsCandidate(source, secondaryKeys);
  return {
    ...baseline,
    strategy: {
      ...baseline.strategy,
      type: strategyType,
    },
    outletName: extensions.outlet_name,
    group: extensions.group,
    groupOverride: extensions.group_override,
    groupWeight: extensions.group_weight,
    useGroupScoring: extensions.use_group_scoring,
    matchWholeWords: extensions.match_whole_words,
    caseSensitive: extensions.case_sensitive,
    automationId: extensions.automation_id,
    matchPersonaDescription: extensions.match_persona_description,
    matchCharacterDescription: extensions.match_character_description,
    matchCharacterPersonality: extensions.match_character_personality,
    matchCharacterDepthPrompt: extensions.match_character_depth_prompt,
    matchScenario: extensions.match_scenario,
    matchCreatorNotes: extensions.match_creator_notes,
    triggers: [...extensions.triggers],
    ignoreBudget: extensions.ignore_budget,
  } as const;
}

function worldbookProjectionFindings(
  issues: readonly Readonly<{ path: readonly PropertyKey[] }>[],
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  const findings: WorkshopDymodTavernIncompatibilityFinding[] = [];
  const primary = issueAt(issues, 'strategy', 'keys');
  if (primary) findings.push(finding(
    'worldbook_primary_keywords_out_of_range',
    sourceListPath('keys', primary, 2),
    `Worldbook primary keywords are limited to ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords} items and ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword} characters per item.`,
  ));
  const secondary = issueAt(issues, 'strategy', 'keysSecondary', 'keys');
  if (secondary) findings.push(finding(
    'worldbook_secondary_keywords_out_of_range',
    sourceListPath('secondary_keys', secondary, 3),
    `Worldbook secondary keywords are limited to ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords} items and ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword} characters per item.`,
  ));
  if (findings.length === 0) findings.push(finding(
    'worldbook_projection_incompatible',
    [],
    'Worldbook content cannot be represented by the current Tavern installation contract.',
  ));
  return Object.freeze(findings);
}

export function prepareWorldbookProjection(
  source: WorkshopDymodWorldbookEntryV1,
  kind: WorkshopEntityEntryKind,
): WorldbookProjectionFacts {
  return Object.freeze({
    kind,
    source,
    target: worldbookFieldsSchemaV2.safeParse(worldbookFieldsCandidateV2(source)),
  });
}

export function isLegacyWorldbookV1Source(
  source: WorkshopDymodWorldbookEntryV1,
): boolean {
  const extensions = source.extensions;
  return extensions.position !== 7
    && extensions.outlet_name === ''
    && extensions.group === ''
    && !extensions.group_override
    && extensions.group_weight === 100
    && !extensions.use_group_scoring
    && extensions.match_whole_words === null
    && extensions.case_sensitive === null
    && extensions.automation_id === ''
    && !extensions.match_persona_description
    && !extensions.match_character_description
    && !extensions.match_character_personality
    && !extensions.match_character_depth_prompt
    && !extensions.match_scenario
    && !extensions.match_creator_notes
    && extensions.triggers.length === 0
    && !extensions.ignore_budget;
}

/** Worldbook and Character entries both install as one Tavern Worldbook entry. */
export function worldbookTavernProjection(
  kind: WorkshopEntityEntryKind,
): RulesTavernProjection<WorkshopEntityEntryKind> {
  return {
    prepare: (content) => prepareWorldbookProjection(workshopDymodWorldbookEntrySchemaV1.parse(content), kind),
    installabilityFindings(facts) {
      const source = facts.source;
      if (
        !source.constant
        && source.extensions.vectorized
        && source.selective
        && source.secondary_keys.length > 0
      ) {
        return Object.freeze([finding(
          'worldbook_vectorized_secondary_filter_incompatible',
          ['extensions', 'vectorized'],
          'Semantic matching and nonempty secondary-keyword filtering cannot both be represented by the current Tavern installation contract.',
        )]);
      }
      return facts.target.success ? [] : worldbookProjectionFindings(facts.target.error.issues);
    },
  };
}
