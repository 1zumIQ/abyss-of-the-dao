import {
  workshopTavernRegexSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  createWorkshopTavernObservableEntryV1,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernRegexV1,
  type WorkshopTavernWorldbookEntryV1,
  type WorkshopTavernWorldbookEntryV2,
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

export type WorkshopDymodTavernIncompatibilityCode =
  | 'worldbook_outlet_position_unsupported'
  | 'worldbook_outlet_name_unsupported'
  | 'worldbook_match_whole_words_unsupported'
  | 'worldbook_case_sensitive_unsupported'
  | 'worldbook_automation_unsupported'
  | 'worldbook_match_persona_description_unsupported'
  | 'worldbook_match_character_description_unsupported'
  | 'worldbook_match_character_personality_unsupported'
  | 'worldbook_match_character_depth_prompt_unsupported'
  | 'worldbook_match_scenario_unsupported'
  | 'worldbook_match_creator_notes_unsupported'
  | 'worldbook_triggers_unsupported'
  | 'worldbook_ignore_budget_unsupported'
  | 'regex_substitute_mode_unsupported';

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

function projectWorldbookFieldsV1(
  source: WorkshopDymodWorldbookEntryV1,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid' | 'name' | 'enabled'> {
  const extensions = source.extensions;
  const position = positionByLocalValue[extensions.position];
  const role = roleByLocalValue[extensions.role];
  const logic = logicByLocalValue[extensions.selectiveLogic];
  if (!position || !role || !logic) {
    throw new TypeError('Workshop Worldbook projection invariant failed');
  }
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

function projectWorldbookFieldsV2(
  source: WorkshopDymodWorldbookEntryV1,
): Omit<WorkshopTavernWorldbookEntryV2, 'uid' | 'name' | 'enabled'> {
  return workshopTavernWorldbookEntrySchemaV2.omit({
    uid: true,
    name: true,
    enabled: true,
  }).parse({
    ...projectWorldbookFieldsV1(source),
    group: source.extensions.group,
    groupOverride: source.extensions.group_override,
    groupWeight: source.extensions.group_weight,
    useGroupScoring: source.extensions.use_group_scoring,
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
    content: projectWorldbookFieldsV1(source),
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
 * Returns every setting that the supported Tavern adapter cannot preserve.
 * ReleaseDocument ordering already owns target order, so source-side
 * display_index UI ordering is intentionally absent from this capability
 * decision. Group behavior is supported by JS-Slash-Runner's actual writer,
 * despite being absent from its public WorldbookEntry TypeScript contract.
 */
export function inspectWorkshopDymodTavernInstallability(
  input: WorkshopDymodTavernInstallabilityInput,
): readonly WorkshopDymodTavernIncompatibilityFinding[] {
  if (input.kind === 'regex') {
    const source = workshopDymodRegexEntrySchemaV1.parse(input.content);
    return Object.freeze(source.substituteRegex === 0 ? [] : [finding(
      'regex_substitute_mode_unsupported',
      ['substituteRegex'],
      '当前 Tavern 安装接口不能保留 Regex 替换模式。',
    )]);
  }

  const source = workshopDymodWorldbookEntrySchemaV1.parse(input.content);
  const extensions = source.extensions;
  const findings: WorkshopDymodTavernIncompatibilityFinding[] = [];
  if (extensions.position === 7) findings.push(finding(
    'worldbook_outlet_position_unsupported',
    ['extensions', 'position'],
    '当前 Tavern 安装接口不能保留 Outlet 插入位置。',
  ));
  if (extensions.outlet_name !== '') findings.push(finding(
    'worldbook_outlet_name_unsupported',
    ['extensions', 'outlet_name'],
    '当前 Tavern 安装接口不能保留 Outlet 名称。',
  ));
  if (extensions.match_whole_words !== null) findings.push(finding(
    'worldbook_match_whole_words_unsupported',
    ['extensions', 'match_whole_words'],
    '当前 Tavern 安装接口不能保留“全词匹配”设置。',
  ));
  if (extensions.case_sensitive !== null) findings.push(finding(
    'worldbook_case_sensitive_unsupported',
    ['extensions', 'case_sensitive'],
    '当前 Tavern 安装接口不能保留大小写匹配设置。',
  ));
  if (extensions.automation_id !== '') findings.push(finding(
    'worldbook_automation_unsupported',
    ['extensions', 'automation_id'],
    '当前 Tavern 安装接口不能保留 Automation ID。',
  ));
  if (extensions.match_persona_description) findings.push(finding(
    'worldbook_match_persona_description_unsupported',
    ['extensions', 'match_persona_description'],
    '当前 Tavern 安装接口不能保留用户设定匹配。',
  ));
  if (extensions.match_character_description) findings.push(finding(
    'worldbook_match_character_description_unsupported',
    ['extensions', 'match_character_description'],
    '当前 Tavern 安装接口不能保留角色描述匹配。',
  ));
  if (extensions.match_character_personality) findings.push(finding(
    'worldbook_match_character_personality_unsupported',
    ['extensions', 'match_character_personality'],
    '当前 Tavern 安装接口不能保留角色性格匹配。',
  ));
  if (extensions.match_character_depth_prompt) findings.push(finding(
    'worldbook_match_character_depth_prompt_unsupported',
    ['extensions', 'match_character_depth_prompt'],
    '当前 Tavern 安装接口不能保留角色深度提示匹配。',
  ));
  if (extensions.match_scenario) findings.push(finding(
    'worldbook_match_scenario_unsupported',
    ['extensions', 'match_scenario'],
    '当前 Tavern 安装接口不能保留场景匹配。',
  ));
  if (extensions.match_creator_notes) findings.push(finding(
    'worldbook_match_creator_notes_unsupported',
    ['extensions', 'match_creator_notes'],
    '当前 Tavern 安装接口不能保留创作者备注匹配。',
  ));
  if (extensions.triggers.length !== 0) findings.push(finding(
    'worldbook_triggers_unsupported',
    ['extensions', 'triggers'],
    '当前 Tavern 安装接口不能保留触发时机设置。',
  ));
  if (extensions.ignore_budget) findings.push(finding(
    'worldbook_ignore_budget_unsupported',
    ['extensions', 'ignore_budget'],
    '当前 Tavern 安装接口不能保留忽略预算设置。',
  ));
  return Object.freeze(findings);
}

function assertWorkshopDymodTavernInstallable(
  input: WorkshopDymodTavernInstallabilityInput,
): void {
  const findings = inspectWorkshopDymodTavernInstallability(input);
  if (findings.length > 0) incompatible(findings);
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

export function projectWorkshopDymodWorldbookToTavernV1(
  rawSource: WorkshopDymodWorldbookEntryV1,
  marker: string,
  enabled: boolean,
): Omit<WorkshopTavernWorldbookEntryV1, 'uid'> {
  const source = workshopDymodWorldbookEntrySchemaV1.parse(rawSource);
  assertWorkshopDymodWorldbookTavernProjectable(source);
  const extensions = source.extensions;
  if (
    extensions.group !== ''
    || extensions.group_override
    || extensions.group_weight !== 100
    || extensions.use_group_scoring
  ) {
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
  assertWorkshopDymodWorldbookTavernProjectable(source);
  return workshopTavernWorldbookEntrySchemaV2.omit({ uid: true }).parse({
    name: marker,
    enabled,
    ...projectWorldbookFieldsV2(source),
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
  assertWorkshopDymodWorldbookTavernProjectable(source);
  const extensions = source.extensions;
  if (
    extensions.group !== ''
    || extensions.group_override
    || extensions.group_weight !== 100
    || extensions.use_group_scoring
  ) return null;

  return workshopTavernWorldbookEntrySchemaV2.omit({ uid: true }).parse({
    name: marker,
    enabled,
    ...projectWorldbookFieldsV1(source),
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
  });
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
