import { defineRule, defineRuleset, runRulesetSync } from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import {
  workshopTavernRegexSchemaV1,
  workshopTavernRegexSchemaV2,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  createWorkshopTavernObservableEntryV1,
  createWorkshopTavernObservableEntryV2,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernObservableEntryV2,
  type WorkshopTavernRegexV1,
  type WorkshopTavernRegexV2,
  type WorkshopTavernWorldbookEntryV1,
  type WorkshopTavernWorldbookEntryV2,
} from '../workshop-tavern';
import {
  regexEntrySchemaV1 as workshopDymodRegexEntrySchemaV1,
  worldbookEntrySchemaV1 as workshopDymodWorldbookEntrySchemaV1,
  type RegexEntryV1 as WorkshopDymodRegexEntryV1,
  type WorldbookEntryV1 as WorkshopDymodWorldbookEntryV1,
} from './content-schemas';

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

export type WorkshopDymodTavernIncompatibilityCode =
  | 'worldbook_primary_keywords_out_of_range'
  | 'worldbook_secondary_keywords_out_of_range'
  | 'worldbook_vectorized_secondary_filter_incompatible'
  | 'worldbook_projection_incompatible'
  | 'regex_trim_strings_out_of_range'
  | 'regex_projection_incompatible';

export type WorkshopDymodTavernIncompatibilityFinding = Readonly<{
  code: WorkshopDymodTavernIncompatibilityCode;
  path: readonly string[];
  message: string;
}>;

export type WorkshopDymodTavernInstallabilityInput =
  | Readonly<{
      kind: 'worldbook' | 'character';
      content: WorkshopDymodWorldbookEntryV1;
    }>
  | Readonly<{
      kind: 'regex';
      content: WorkshopDymodRegexEntryV1;
    }>;

function finding(
  code: WorkshopDymodTavernIncompatibilityCode,
  path: readonly string[],
  message: string,
): WorkshopDymodTavernIncompatibilityFinding {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

export class WorkshopDymodTavernIncompatibilityError extends TypeError {
  readonly findings: readonly WorkshopDymodTavernIncompatibilityFinding[];

  constructor(findings: readonly WorkshopDymodTavernIncompatibilityFinding[]) {
    super('Workshop entry uses settings unavailable in the supported Tavern API');
    this.name = 'WorkshopDymodTavernIncompatibilityError';
    this.findings = Object.freeze([...findings]);
  }
}

function incompatible(
  findings: readonly WorkshopDymodTavernIncompatibilityFinding[],
): never {
  throw new WorkshopDymodTavernIncompatibilityError(findings);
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

function projectWorldbookFieldsV1(
  source: WorkshopDymodWorldbookEntryV1,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid' | 'name' | 'enabled'> {
  return workshopTavernWorldbookEntrySchemaV1.omit({
    uid: true,
    name: true,
    enabled: true,
  }).parse(worldbookFieldsCandidate(source, source.secondary_keys));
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
  const secondaryKeys = strategyType === 'selective' && source.selective
    ? source.secondary_keys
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

function regexFieldsCandidate(
  source: WorkshopDymodRegexEntryV1,
) {
  return {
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
  } as const;
}

function projectRegexFieldsV1(
  source: WorkshopDymodRegexEntryV1,
): Omit<WorkshopTavernRegexV1, 'id' | 'scriptName' | 'enabled'> {
  return workshopTavernRegexSchemaV1.omit({
    id: true,
    scriptName: true,
    enabled: true,
  }).parse(regexFieldsCandidate(source));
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
    content: projectWorldbookFieldsV1(source),
  });
}

export function projectWorkshopDymodWorldbookObservableV2(
  rawSource: unknown,
): WorkshopTavernObservableEntryV2 {
  const source = workshopDymodWorldbookObservableSourceSchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return createWorkshopTavernObservableEntryV2({
    kind: 'worldbook',
    content: projection.target,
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
      ...projectRegexFieldsV1(source),
      substituteRegex: source.substituteRegex,
    },
  });
}

export function projectWorkshopDymodRegexObservableV2(
  rawSource: unknown,
): WorkshopTavernObservableEntryV2 {
  const source = workshopDymodRegexObservableSourceSchemaV1.parse(rawSource);
  const projection = resolveRegexFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return createWorkshopTavernObservableEntryV2({
    kind: 'regex',
    content: projection.target,
  });
}

type ProjectionIssue = Readonly<{ path: readonly PropertyKey[] }>;
type ProjectionResult<T> =
  | Readonly<{
      success: true;
      target: T;
      findings: readonly [];
    }>
  | Readonly<{
      success: false;
      findings: readonly WorkshopDymodTavernIncompatibilityFinding[];
    }>;

function issueAt(
  issues: readonly ProjectionIssue[],
  ...prefix: readonly PropertyKey[]
): ProjectionIssue | undefined {
  return issues.find(({ path }) => prefix.every(
    (segment, index) => path[index] === segment,
  ));
}

function sourceListPath(
  sourceField: string,
  issue: ProjectionIssue,
  targetPrefixLength: number,
): readonly string[] {
  const index = issue.path[targetPrefixLength];
  return typeof index === 'number'
    ? [sourceField, String(index)]
    : [sourceField];
}

function worldbookProjectionFindings(
  issues: readonly ProjectionIssue[],
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  const findings: WorkshopDymodTavernIncompatibilityFinding[] = [];
  const primary = issueAt(issues, 'strategy', 'keys');
  if (primary) findings.push(finding(
    'worldbook_primary_keywords_out_of_range',
    sourceListPath('keys', primary, 2),
    '世界书主关键词最多 256 项，且每项最多 4096 个字符。',
  ));
  const secondary = issueAt(issues, 'strategy', 'keysSecondary', 'keys');
  if (secondary) findings.push(finding(
    'worldbook_secondary_keywords_out_of_range',
    sourceListPath('secondary_keys', secondary, 3),
    '世界书次关键词最多 256 项，且每项最多 4096 个字符。',
  ));
  if (findings.length === 0) findings.push(finding(
    'worldbook_projection_incompatible',
    [],
    '世界书内容不能由当前 Tavern 安装契约表示。',
  ));
  return Object.freeze(findings);
}

function regexProjectionFindings(
  issues: readonly ProjectionIssue[],
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  const trimStrings = issueAt(issues, 'trimStrings');
  if (trimStrings) return Object.freeze([finding(
    'regex_trim_strings_out_of_range',
    sourceListPath('trimStrings', trimStrings, 1),
    'Regex trimStrings 最多 256 项，且每项最多 4096 个字符。',
  )]);
  return Object.freeze([finding(
    'regex_projection_incompatible',
    [],
    'Regex 内容不能由当前 Tavern 安装契约表示。',
  )]);
}

type WorldbookProjectionTarget = Omit<
  WorkshopTavernWorldbookEntryV2,
  'uid' | 'name' | 'enabled'
>;
type RegexProjectionTarget = Omit<
  WorkshopTavernRegexV2,
  'id' | 'scriptName' | 'enabled'
>;
type WorldbookProjectionFacts = Readonly<{
  kind: 'worldbook' | 'character';
  source: WorkshopDymodWorldbookEntryV1;
  target: z.ZodSafeParseResult<WorldbookProjectionTarget>;
}>;
type RegexProjectionFacts = Readonly<{
  kind: 'regex';
  source: WorkshopDymodRegexEntryV1;
  target: z.ZodSafeParseResult<RegexProjectionTarget>;
}>;

export type WorkshopDymodTavernProjectionFacts =
  | WorldbookProjectionFacts
  | RegexProjectionFacts;

function prepareWorldbookProjection(
  source: WorkshopDymodWorldbookEntryV1,
  kind: 'worldbook' | 'character',
): WorldbookProjectionFacts {
  return Object.freeze({
    kind,
    source,
    target: workshopTavernWorldbookEntrySchemaV2.omit({
      uid: true,
      name: true,
      enabled: true,
    }).safeParse(worldbookFieldsCandidateV2(source)),
  });
}

function prepareRegexProjection(
  source: WorkshopDymodRegexEntryV1,
): RegexProjectionFacts {
  return Object.freeze({
    kind: 'regex',
    source,
    target: workshopTavernRegexSchemaV2.omit({
      id: true,
      scriptName: true,
      enabled: true,
    }).safeParse({
      ...regexFieldsCandidate(source),
      substituteRegex: source.substituteRegex,
    }),
  });
}

/** Decodes source content and prepares one target parse for rules and writing. */
export function prepareWorkshopDymodTavernProjection(
  input: Extract<WorkshopDymodTavernInstallabilityInput, { kind: 'regex' }>,
): RegexProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: Extract<
    WorkshopDymodTavernInstallabilityInput,
    { kind: 'worldbook' | 'character' }
  >,
): WorldbookProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: WorkshopDymodTavernInstallabilityInput,
): WorkshopDymodTavernProjectionFacts;
export function prepareWorkshopDymodTavernProjection(
  input: WorkshopDymodTavernInstallabilityInput,
): WorkshopDymodTavernProjectionFacts {
  return input.kind === 'regex'
    ? prepareRegexProjection(workshopDymodRegexEntrySchemaV1.parse(input.content))
    : prepareWorldbookProjection(
        workshopDymodWorldbookEntrySchemaV1.parse(input.content),
        input.kind,
      );
}

export const tavernInstallabilityRule = defineRule<
  WorkshopDymodTavernProjectionFacts,
  WorkshopDymodTavernIncompatibilityFinding
>({
  ruleId: 'tavern.installability',
  ruleVersion: '1',
  target: 'entries',
  evaluate(facts) {
    if (facts.kind === 'regex') {
      return facts.target.success ? [] : regexProjectionFindings(facts.target.error.issues);
    }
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
        '语义匹配与非空次关键词过滤不能由当前 Tavern 安装契约同时表示。',
      )]);
    }
    return facts.target.success ? [] : worldbookProjectionFindings(facts.target.error.issues);
  },
});

export const tavernInstallabilityCheckRuleset = defineRuleset({
  rulesetVersion: 'tavern-installability-check.v1',
  rules: [{ definition: tavernInstallabilityRule, severity: 'error' }],
});

// Installation deliberately selects no author-only character naming policy.
export const tavernInstallationRuleset = defineRuleset({
  rulesetVersion: 'tavern-installation.v1',
  rules: [{ definition: tavernInstallabilityRule, severity: 'error' }],
});

function checkedProjection<Target>(
  facts: WorkshopDymodTavernProjectionFacts,
  target: z.ZodSafeParseResult<Target>,
): ProjectionResult<Target> {
  const result = runRulesetSync(tavernInstallationRuleset, facts);
  const findings = result.results.flatMap((rule) => rule.findings);
  if (result.summary.gate === 'blocked') {
    return Object.freeze({ success: false, findings: Object.freeze(findings) });
  }
  if (!target.success) {
    throw new TypeError('Workshop Tavern projection rule did not reject an invalid target');
  }
  return Object.freeze({
    success: true,
    target: target.data,
    findings: Object.freeze([]) as readonly [],
  });
}

function resolveWorldbookFieldsV2(
  source: WorkshopDymodWorldbookEntryV1,
): ProjectionResult<WorldbookProjectionTarget> {
  const facts = prepareWorldbookProjection(source, 'worldbook');
  return checkedProjection(facts, facts.target);
}

function resolveRegexFieldsV2(
  source: WorkshopDymodRegexEntryV1,
): ProjectionResult<RegexProjectionTarget> {
  const facts = prepareRegexProjection(source);
  return checkedProjection(facts, facts.target);
}

/** Returns the exact failure produced by the current normalized target. */
export function inspectWorkshopDymodTavernInstallability(
  input: WorkshopDymodTavernInstallabilityInput,
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  const facts = prepareWorkshopDymodTavernProjection(input);
  const result = runRulesetSync(tavernInstallabilityCheckRuleset, facts);
  return Object.freeze(result.results.flatMap((rule) => rule.findings));
}

function assertWorkshopDymodTavernInstallable(
  input: WorkshopDymodTavernInstallabilityInput,
): void {
  const facts = prepareWorkshopDymodTavernProjection(input);
  const result = runRulesetSync(tavernInstallationRuleset, facts);
  if (result.summary.gate === 'blocked') {
    incompatible(result.results.flatMap((rule) => rule.findings));
  }
}

export function assertWorkshopDymodWorldbookTavernProjectable(
  rawSource: WorkshopDymodWorldbookEntryV1,
): void {
  assertWorkshopDymodTavernInstallable({
    kind: 'worldbook',
    content: rawSource,
  });
}

export function assertWorkshopDymodRegexTavernProjectable(
  rawSource: WorkshopDymodRegexEntryV1,
): void {
  assertWorkshopDymodTavernInstallable({
    kind: 'regex',
    content: rawSource,
  });
}

function isLegacyWorldbookV1Source(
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

export function projectWorkshopDymodWorldbookToTavernV1(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  if (!isLegacyWorldbookV1Source(source)) {
    throw new TypeError(
      'Workshop entry uses settings unavailable in Tavern Worldbook V1',
    );
  }
  const projected = workshopTavernWorldbookEntrySchemaV1.omit({ uid: true })
    .parse({
      name: marker,
      enabled,
      ...projectWorldbookFieldsV1(source),
    });
  return projected;
}

export function projectWorkshopDymodWorldbookToTavernV2(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV2, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return workshopTavernWorldbookEntrySchemaV2.omit({ uid: true }).parse({
    name: marker,
    enabled,
    ...projection.target,
  });
}

/**
 * Reconstructs the shape written by the shipped V1 projector after the
 * current reader normalizes its absent group fields. A non-null result is
 * only possible when the signed source was representable by that writer.
 */
export function projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV2, 'uid'> | null {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  const projection = resolveWorldbookFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  if (!isLegacyWorldbookV1Source(source)) return null;

  return workshopTavernWorldbookEntrySchemaV2.omit({ uid: true }).parse({
    name: marker,
    enabled,
    ...projectWorldbookFieldsV1(source),
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
  });
}

export function projectWorkshopDymodRegexToTavernV1(
  rawSource: WorkshopDymodRegexEntryV1,
  marker: string,
  id: string,
  enabled: boolean,
): WorkshopTavernRegexV1 {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  if (source.substituteRegex !== 0) {
    throw new TypeError(
      'Workshop entry uses settings unavailable in Tavern Regex V1',
    );
  }
  return workshopTavernRegexSchemaV1.parse({
    id,
    scriptName: marker,
    enabled,
    ...projectRegexFieldsV1(source),
  });
}

export function projectWorkshopDymodRegexToTavernV2(
  rawSource: WorkshopDymodRegexEntryV1,
  marker: string,
  id: string,
  enabled: boolean,
): WorkshopTavernRegexV2 {
  const source = workshopDymodRegexEntrySchemaV1.parse(rawSource);
  const projection = resolveRegexFieldsV2(source);
  if (!projection.success) incompatible(projection.findings);
  return workshopTavernRegexSchemaV2.parse({
    id,
    scriptName: marker,
    enabled,
    ...projection.target,
  });
}
