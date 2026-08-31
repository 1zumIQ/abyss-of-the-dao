import { z } from 'zod';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import {
  inspectWorkshopDymodTavernInstallability,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';

import {
  WorkshopBoundedJsonError,
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  decodeWorkshopBoundedJsonText,
  draftRegexEntrySchemaV1,
  draftWorldbookEntrySchemaV1,
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
  workshopJsonDiagnosticPathSegment,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  requireWorkshopAuthoringEntrySize,
} from './section-size';

export const WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES =
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes;
export const WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES = 4_096;
// Normalized candidates fill current Workshop defaults, but keep derived
// Worldbook presentation fields out of the transport. The serialized candidate
// collection gets its own ceiling so server-side JSON decoding stays well below
// the Cloudflare isolate memory budget.
export const WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES = 20 * 1024 * 1024;
export const WORKSHOP_TAVERN_JSON_IMPORT_MAX_ISSUE_SAMPLES_PER_SEVERITY = 100;

export const tavernJsonImportModeSchemaV1 = z.enum(['append', 'replace']);
export type TavernJsonImportModeV1 = z.infer<typeof tavernJsonImportModeSchemaV1>;

const importedWorldbookContentSchemaV1 = z.strictObject({
  worldbook: draftWorldbookEntrySchemaV1.omit({ id: true }),
});
const importedRegexContentSchemaV1 = draftRegexEntrySchemaV1.omit({ id: true });

export const tavernJsonImportEntryCandidateSchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    sourceId: draftWorldbookEntrySchemaV1.shape.id,
    content: importedWorldbookContentSchemaV1,
  }),
  z.strictObject({
    type: z.literal('regex'),
    sourceId: draftRegexEntrySchemaV1.shape.id.nullable(),
    content: importedRegexContentSchemaV1,
  }),
]);

export type TavernJsonImportEntryCandidateV1 = z.infer<
  typeof tavernJsonImportEntryCandidateSchemaV1
>;

/**
 * Tavern uses the Worldbook memo as its visible label, while Workshop keeps
 * that memo verbatim and projects a separate Draft display name. Keep this
 * derivation beside the import candidate contract so preview and mutation
 * cannot disagree about which candidate produces a valid Draft entry.
 */
export function deriveTavernWorldbookImportDisplayName(comment: string): string {
  return comment.trim();
}

export type TavernJsonImportFormat = 'worldbook' | 'regex-single' | 'regex-batch';
export type TavernJsonImportIssueCode =
  | 'collection-empty'
  | 'collection-too-large'
  | 'compatibility-conversion'
  | 'duplicate-key'
  | 'field-conflict'
  | 'field-invalid'
  | 'identity-conflict'
  | 'identity-reassigned'
  | 'installation-incompatible'
  | 'json-syntax'
  | 'resource-limit'
  | 'source-too-large'
  | 'text-normalized'
  | 'unsupported-field'
  | 'unsupported-root';

export type TavernJsonImportIssue = Readonly<{
  severity: 'error' | 'warning';
  code: TavernJsonImportIssueCode;
  path: string;
  message: string;
}>;

export type TavernJsonImportExistingEntry = Readonly<{
  type: DraftEntryV1['type'];
  localId: string | number;
}>;

export type TavernJsonImportPreview = Readonly<{
  format: TavernJsonImportFormat | null;
  entries: readonly TavernJsonImportEntryCandidateV1[];
  counts: Readonly<{ total: number; worldbook: number; regex: number }>;
  issues: readonly TavernJsonImportIssue[];
  canImport: boolean;
}>;

export type TavernJsonImportParseOptions = Readonly<{
  mode: TavernJsonImportModeV1;
  existingEntries: readonly TavernJsonImportExistingEntry[];
}>;

const nullableIntegerSchema = z.number().int().safe().nullable();
const tavernWorldbookEntrySchema = z.looseObject({
  uid: z.number().int().nonnegative().safe().optional(),
  displayIndex: z.number().int().safe().optional(),
  comment: z.string().default(''),
  content: z.string().default(''),
  key: z.array(z.string()).default([]),
  keysecondary: z.array(z.string()).default([]),
  constant: z.boolean().default(false),
  vectorized: z.boolean().default(false),
  selective: z.boolean().default(true),
  selectiveLogic: z.number().int().safe().default(0),
  addMemo: z.boolean().default(false),
  order: z.number().int().safe().default(100),
  position: z.number().int().safe().default(0),
  disable: z.boolean().default(false),
  ignoreBudget: z.boolean().default(false),
  excludeRecursion: z.boolean().default(false),
  preventRecursion: z.boolean().default(false),
  matchPersonaDescription: z.boolean().default(false),
  matchCharacterDescription: z.boolean().default(false),
  matchCharacterPersonality: z.boolean().default(false),
  matchCharacterDepthPrompt: z.boolean().default(false),
  matchScenario: z.boolean().default(false),
  matchCreatorNotes: z.boolean().default(false),
  delayUntilRecursion: z.union([z.boolean(), z.number().int().safe()]).default(0),
  probability: z.number().int().safe().default(100),
  useProbability: z.boolean().default(true),
  depth: z.number().int().safe().default(4),
  outletName: z.string().default(''),
  group: z.string().default(''),
  groupOverride: z.boolean().default(false),
  groupWeight: z.number().int().safe().default(100),
  scanDepth: nullableIntegerSchema.default(null),
  caseSensitive: z.boolean().nullable().default(null),
  matchWholeWords: z.boolean().nullable().default(null),
  useGroupScoring: z.boolean().nullable().default(null),
  automationId: z.string().default(''),
  role: z.number().int().safe().nullable().default(0),
  sticky: nullableIntegerSchema.default(null),
  cooldown: nullableIntegerSchema.default(null),
  delay: nullableIntegerSchema.default(null),
  triggers: z.array(z.string()).default([]),
});

const tavernRegexSchema = z.looseObject({
  id: z.string().optional(),
  scriptName: z.string(),
  findRegex: z.string().default(''),
  replaceString: z.string().default(''),
  trimStrings: z.array(z.string()).default([]),
  placement: z.array(z.number().int().safe()).default([]),
  disabled: z.boolean().default(false),
  markdownOnly: z.boolean().default(false),
  promptOnly: z.boolean().default(false),
  runOnEdit: z.boolean().default(false),
  substituteRegex: z.number().int().safe().default(0),
  minDepth: nullableIntegerSchema.default(null),
  maxDepth: nullableIntegerSchema.default(null),
});

const WORLD_ENTRY_FIELDS = new Set([
  'uid',
  'displayIndex',
  'comment',
  'content',
  'key',
  'keysecondary',
  'constant',
  'vectorized',
  'selective',
  'selectiveLogic',
  'addMemo',
  'order',
  'position',
  'disable',
  'ignoreBudget',
  'excludeRecursion',
  'preventRecursion',
  'matchPersonaDescription',
  'matchCharacterDescription',
  'matchCharacterPersonality',
  'matchCharacterDepthPrompt',
  'matchScenario',
  'matchCreatorNotes',
  'delayUntilRecursion',
  'probability',
  'useProbability',
  'depth',
  'outletName',
  'group',
  'groupOverride',
  'groupWeight',
  'scanDepth',
  'caseSensitive',
  'matchWholeWords',
  'useGroupScoring',
  'automationId',
  'role',
  'sticky',
  'cooldown',
  'delay',
  'triggers',
  'characterFilter',
  'extra',
  'characterFilterNames',
  'characterFilterTags',
  'characterFilterExclude',
]);

const REGEX_FIELDS = new Set([
  'id',
  'scriptName',
  'findRegex',
  'replaceString',
  'trimStrings',
  'placement',
  'disabled',
  'markdownOnly',
  'promptOnly',
  'runOnEdit',
  'substituteRegex',
  'minDepth',
  'maxDepth',
]);

const REGEX_PLACEMENTS = new Set([1, 2, 3, 5, 6]);
const FALLBACK_REGEX_ID = '00000000-0000-4000-8000-000000000000';
const utf8Encoder = new TextEncoder();
type LocatedCandidate = Readonly<{
  path: string;
  candidate: TavernJsonImportEntryCandidateV1;
}>;

function pointerSegment(value: string | number): string {
  return String(workshopJsonDiagnosticPathSegment(value))
    .replaceAll('~', '~0')
    .replaceAll('/', '~1');
}

function pointer(path: string, ...segments: readonly (string | number)[]): string {
  return `${path}${segments.map((segment) => `/${pointerSegment(segment)}`).join('')}`;
}

function issue(
  severity: TavernJsonImportIssue['severity'],
  code: TavernJsonImportIssueCode,
  path: string,
  message: string,
): TavernJsonImportIssue {
  return Object.freeze({ severity, code, path, message });
}

class TavernJsonImportIssueCollector {
  readonly #errors: TavernJsonImportIssue[] = [];
  readonly #warnings: TavernJsonImportIssue[] = [];
  #omittedErrors = 0;
  #omittedWarnings = 0;

  add(value: TavernJsonImportIssue): void {
    const retained = value.severity === 'error' ? this.#errors : this.#warnings;
    if (retained.length < WORKSHOP_TAVERN_JSON_IMPORT_MAX_ISSUE_SAMPLES_PER_SEVERITY) {
      retained.push(value);
      return;
    }
    if (value.severity === 'error') this.#omittedErrors += 1;
    else this.#omittedWarnings += 1;
  }

  get hasErrors(): boolean {
    return this.#errors.length > 0 || this.#omittedErrors > 0;
  }

  snapshot(): readonly TavernJsonImportIssue[] {
    const omitted = this.#omittedErrors + this.#omittedWarnings;
    const omittedMessage = this.#omittedErrors > 0
      ? `另有 ${this.#omittedErrors} 个阻断问题和 ${this.#omittedWarnings} 个转换提示未逐项展示。`
      : `另有 ${this.#omittedWarnings} 个转换提示未逐项展示。`;
    const summary = omitted === 0
      ? []
      : [issue(
        this.#omittedErrors > 0 ? 'error' : 'warning',
        'resource-limit',
        '',
        omittedMessage,
      )];
    return Object.freeze([...this.#errors, ...this.#warnings, ...summary]);
  }
}

function emptyPreview(issues: readonly TavernJsonImportIssue[]): TavernJsonImportPreview {
  return Object.freeze({
    format: null,
    entries: Object.freeze([]),
    counts: Object.freeze({ total: 0, worldbook: 0, regex: 0 }),
    issues: Object.freeze([...issues]),
    canImport: false,
  });
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function meaningful(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

function normalizeText(
  value: string,
  path: string,
  issues: TavernJsonImportIssueCollector,
): string {
  if (!isWellFormedUnicode(value)) {
    issues.add(issue(
      'error',
      'field-invalid',
      path,
      '文本包含无法安全保存的 Unicode 字符。',
    ));
    return value;
  }
  const normalized = value.replaceAll(/\r\n?/gu, '\n').normalize('NFC');
  if (normalized !== value) {
    issues.add(issue(
      'warning',
      'text-normalized',
      path,
      '文本将按 Workshop 要求转换为 LF 换行并使用 NFC Unicode。',
    ));
  }
  return normalized;
}

function normalizeTextList(
  values: readonly string[],
  path: string,
  issues: TavernJsonImportIssueCollector,
): string[] {
  return values.map((value, index) => normalizeText(value, pointer(path, index), issues));
}

function zodIssuePath(basePath: string, path: PropertyKey[]): string {
  return pointer(
    basePath,
    ...path.map((segment) => typeof segment === 'symbol' ? String(segment) : segment),
  );
}

function appendZodIssues(
  error: z.ZodError,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  for (const invalid of error.issues) {
    issues.add(issue(
      'error',
      'field-invalid',
      zodIssuePath(basePath, invalid.path),
      invalid.code === 'invalid_type'
        ? '字段类型不符合支持的 Tavern 导出格式。'
        : '字段值无法转换为 Workshop 条目。',
    ));
  }
}

function appendUnsupportedFields(
  raw: Readonly<Record<string, unknown>>,
  knownFields: ReadonlySet<string>,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  for (const [field, value] of Object.entries(raw)) {
    if (knownFields.has(field) || !meaningful(value)) continue;
    issues.add(issue(
      'warning',
      'unsupported-field',
      pointer(basePath, field),
      '此 Tavern 字段没有对应的 Workshop 条目字段，不会导入。',
    ));
  }
}

function appendWorldbookUnsupportedFields(
  raw: Readonly<Record<string, unknown>>,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  appendUnsupportedFields(raw, WORLD_ENTRY_FIELDS, basePath, issues);
  const unsupported = [
    ['characterFilterNames', raw.characterFilterNames],
    ['characterFilterTags', raw.characterFilterTags],
    ['characterFilterExclude', raw.characterFilterExclude],
    ['extra', raw.extra],
  ] as const;
  for (const [field, value] of unsupported) {
    if (!meaningful(value)) continue;
    issues.add(issue(
      'warning',
      'unsupported-field',
      pointer(basePath, field),
      '此 Tavern 扩展字段没有对应的 Workshop 语义，不会导入。',
    ));
  }
  const characterFilter = raw.characterFilter;
  const hasCharacterFilterSemantics = !isRecord(characterFilter)
    ? meaningful(characterFilter)
    : Object.entries(characterFilter).some(([field, value]) => (
      field === 'isExclude'
        ? value === true
        : meaningful(value)
    ));
  if (hasCharacterFilterSemantics) {
    issues.add(issue(
      'warning',
      'unsupported-field',
      pointer(basePath, 'characterFilter'),
      'Tavern 角色筛选没有对应的 Workshop 条目语义，不会导入。',
    ));
  }
}

function appendCandidateIssues(
  candidate: unknown,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): TavernJsonImportEntryCandidateV1 | null {
  const parsed = tavernJsonImportEntryCandidateSchemaV1.safeParse(candidate);
  if (!parsed.success) {
    appendZodIssues(parsed.error, basePath, issues);
    return null;
  }
  const fullEntry: DraftEntryV1 = parsed.data.type === 'worldbook'
    ? {
      type: 'worldbook',
      content: {
        displayName: deriveTavernWorldbookImportDisplayName(
          parsed.data.content.worldbook.comment,
        ),
        images: [],
        worldbook: {
          id: parsed.data.sourceId,
          ...parsed.data.content.worldbook,
        },
      },
    }
    : {
      type: 'regex',
      content: {
        id: parsed.data.sourceId ?? FALLBACK_REGEX_ID,
        ...parsed.data.content,
      },
    };
  try {
    requireWorkshopAuthoringEntrySize(fullEntry);
  } catch {
    issues.add(issue(
      'error',
      'field-invalid',
      basePath,
      '转换后的单个 Workshop 条目超过 1 MiB 上限。',
    ));
    return null;
  }
  return parsed.data;
}

const WORLD_ENTRY_SOURCE_FIELDS: Readonly<Record<string, string>> = {
  id: 'uid',
  keys: 'key',
  secondary_keys: 'keysecondary',
  comment: 'comment',
  content: 'content',
  constant: 'constant',
  selective: 'selective',
  insertion_order: 'order',
  enabled: 'disable',
  position: 'position',
};

const WORLD_EXTENSION_SOURCE_FIELDS: Readonly<Record<string, string>> = {
  position: 'position',
  exclude_recursion: 'excludeRecursion',
  display_index: 'displayIndex',
  probability: 'probability',
  useProbability: 'useProbability',
  depth: 'depth',
  selectiveLogic: 'selectiveLogic',
  outlet_name: 'outletName',
  group: 'group',
  group_override: 'groupOverride',
  group_weight: 'groupWeight',
  prevent_recursion: 'preventRecursion',
  delay_until_recursion: 'delayUntilRecursion',
  scan_depth: 'scanDepth',
  match_whole_words: 'matchWholeWords',
  use_group_scoring: 'useGroupScoring',
  case_sensitive: 'caseSensitive',
  automation_id: 'automationId',
  role: 'role',
  vectorized: 'vectorized',
  sticky: 'sticky',
  cooldown: 'cooldown',
  delay: 'delay',
  match_persona_description: 'matchPersonaDescription',
  match_character_description: 'matchCharacterDescription',
  match_character_personality: 'matchCharacterPersonality',
  match_character_depth_prompt: 'matchCharacterDepthPrompt',
  match_scenario: 'matchScenario',
  match_creator_notes: 'matchCreatorNotes',
  triggers: 'triggers',
  ignore_budget: 'ignoreBudget',
};

function worldbookPublishIssuePath(basePath: string, rawPath: PropertyKey[]): string {
  const path = rawPath.map((segment) => typeof segment === 'symbol' ? String(segment) : segment);
  if (path[0] === 'displayName') return pointer(basePath, 'comment', ...path.slice(1));
  if (path[0] !== 'worldbook') return pointer(basePath, ...path);
  if (path[1] === 'extensions' && typeof path[2] === 'string') {
    return pointer(
      basePath,
      WORLD_EXTENSION_SOURCE_FIELDS[path[2]] ?? path[2],
      ...path.slice(3),
    );
  }
  if (typeof path[1] === 'string') {
    return pointer(
      basePath,
      WORLD_ENTRY_SOURCE_FIELDS[path[1]] ?? path[1],
      ...path.slice(2),
    );
  }
  return basePath;
}

function appendPublishIssues(
  error: z.ZodError,
  pathFor: (path: PropertyKey[]) => string,
  issues: TavernJsonImportIssueCollector,
): void {
  const reportedPaths = new Set<string>();
  for (const invalid of error.issues) {
    const path = pathFor(invalid.path);
    if (reportedPaths.has(path)) continue;
    reportedPaths.add(path);
    issues.add(issue(
      'warning',
      'field-invalid',
      path,
      '该字段可写入草稿，但不符合 Workshop 发布约束，需要导入后调整。',
    ));
  }
}

function appendWorldbookPublishIssues(
  candidate: Extract<TavernJsonImportEntryCandidateV1, { type: 'worldbook' }>,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  const recursionDelay = candidate.content.worldbook.extensions.delay_until_recursion;
  const parsed = worldbookEntitySchemaV1.safeParse({
    displayName: deriveTavernWorldbookImportDisplayName(
      candidate.content.worldbook.comment,
    ),
    images: [],
    worldbook: {
      id: candidate.sourceId,
      ...candidate.content.worldbook,
      extensions: {
        ...candidate.content.worldbook.extensions,
        delay_until_recursion: recursionDelay === 1 ? true : recursionDelay,
      },
    },
  });
  if (!parsed.success) {
    appendPublishIssues(
      parsed.error,
      (path) => worldbookPublishIssuePath(basePath, path),
      issues,
    );
    return;
  }
  for (const finding of inspectWorkshopDymodTavernInstallability({
    kind: 'worldbook',
    content: parsed.data.worldbook,
  })) {
    issues.add(issue(
      'error',
      'installation-incompatible',
      worldbookPublishIssuePath(
        basePath,
        ['worldbook', ...finding.path],
      ),
      finding.message,
    ));
  }
}

function appendRegexPublishIssues(
  candidate: Extract<TavernJsonImportEntryCandidateV1, { type: 'regex' }>,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  const parsed = regexEntrySchemaV1.safeParse({
    id: candidate.sourceId ?? FALLBACK_REGEX_ID,
    ...candidate.content,
  });
  if (!parsed.success) {
    appendPublishIssues(
      parsed.error,
      (path) => zodIssuePath(basePath, path),
      issues,
    );
    return;
  }
  for (const finding of inspectWorkshopDymodTavernInstallability({
    kind: 'regex',
    content: parsed.data,
  })) {
    issues.add(issue(
      'error',
      'installation-incompatible',
      zodIssuePath(basePath, [...finding.path]),
      finding.message,
    ));
  }
}

function parseWorldbookSourceId(
  rawUid: number | undefined,
  recordKey: string,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): number | null {
  const keyId = /^(?:0|[1-9][0-9]*)$/u.test(recordKey)
    ? Number(recordKey)
    : Number.NaN;
  const validKeyId = Number.isSafeInteger(keyId) ? keyId : null;
  if (rawUid === undefined) {
    if (validKeyId === null) {
      issues.add(issue(
        'error',
        'field-invalid',
        pointer(basePath, 'uid'),
        '世界书条目缺少合法 Tavern UID，record key 也无法恢复该身份。',
      ));
      return null;
    }
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'uid'),
      '条目缺少 uid，将使用世界书 record key 作为 Tavern UID。',
    ));
    return validKeyId;
  }
  if (validKeyId !== null && validKeyId !== rawUid) {
    issues.add(issue(
      'warning',
      'field-conflict',
      pointer(basePath, 'uid'),
      `record key ${validKeyId} 与 uid ${rawUid} 不一致，将以 uid 为准。`,
    ));
  }
  return rawUid;
}

function normalizeTimedEffect(
  value: number | null,
  path: string,
  issues: TavernJsonImportIssueCollector,
): number | null {
  if (value === null || value > 0) return value;
  issues.add(issue(
    'warning',
    'compatibility-conversion',
    path,
    '非正数 Tavern timed effect 将按 SillyTavern 语义转换为未设置。',
  ));
  return null;
}

function parseWorldbookEntry(
  rawInput: unknown,
  recordKey: string,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): LocatedCandidate | null {
  const parsed = tavernWorldbookEntrySchema.safeParse(rawInput);
  if (!parsed.success) {
    appendZodIssues(parsed.error, basePath, issues);
    return null;
  }
  const raw = parsed.data;
  const sourceId = parseWorldbookSourceId(raw.uid, recordKey, basePath, issues);
  if (sourceId === null) return null;

  appendWorldbookUnsupportedFields(
    isRecord(rawInput) ? rawInput : {},
    basePath,
    issues,
  );
  if (raw.useGroupScoring === null) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'useGroupScoring'),
      'Workshop 不保存“沿用 Tavern 全局 group scoring”，将转换为关闭。',
    ));
  }

  const comment = normalizeText(raw.comment, pointer(basePath, 'comment'), issues);
  const content = normalizeText(raw.content, pointer(basePath, 'content'), issues);
  if (deriveTavernWorldbookImportDisplayName(comment) !== comment) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'comment'),
      'Workshop 条目名称将移除 Tavern memo 的首尾空白；原始 memo 内容会保留。',
    ));
  }
  const candidate = appendCandidateIssues({
    type: 'worldbook',
    sourceId,
    content: {
      worldbook: {
        keys: normalizeTextList(raw.key, pointer(basePath, 'key'), issues),
        secondary_keys: normalizeTextList(
          raw.keysecondary,
          pointer(basePath, 'keysecondary'),
          issues,
        ),
        comment,
        content,
        constant: raw.constant,
        selective: raw.selective,
        insertion_order: raw.order,
        enabled: !raw.disable,
        position: raw.position === 0 ? 'before_char' : 'after_char',
        use_regex: true,
        extensions: {
          position: raw.position,
          exclude_recursion: raw.excludeRecursion,
          display_index: raw.displayIndex ?? sourceId,
          probability: raw.probability,
          useProbability: raw.useProbability,
          depth: raw.depth,
          selectiveLogic: raw.selectiveLogic,
          outlet_name: normalizeText(raw.outletName, pointer(basePath, 'outletName'), issues),
          group: normalizeText(raw.group, pointer(basePath, 'group'), issues),
          group_override: raw.groupOverride,
          group_weight: raw.groupWeight,
          prevent_recursion: raw.preventRecursion,
          delay_until_recursion: raw.delayUntilRecursion === 0
            ? false
            : raw.delayUntilRecursion,
          scan_depth: raw.scanDepth,
          match_whole_words: raw.matchWholeWords,
          use_group_scoring: raw.useGroupScoring ?? false,
          case_sensitive: raw.caseSensitive,
          automation_id: normalizeText(
            raw.automationId,
            pointer(basePath, 'automationId'),
            issues,
          ),
          role: raw.role ?? 0,
          vectorized: raw.vectorized,
          sticky: normalizeTimedEffect(raw.sticky, pointer(basePath, 'sticky'), issues),
          cooldown: normalizeTimedEffect(raw.cooldown, pointer(basePath, 'cooldown'), issues),
          delay: normalizeTimedEffect(raw.delay, pointer(basePath, 'delay'), issues),
          match_persona_description: raw.matchPersonaDescription,
          match_character_description: raw.matchCharacterDescription,
          match_character_personality: raw.matchCharacterPersonality,
          match_character_depth_prompt: raw.matchCharacterDepthPrompt,
          match_scenario: raw.matchScenario,
          match_creator_notes: raw.matchCreatorNotes,
          triggers: raw.triggers,
          ignore_budget: raw.ignoreBudget,
        },
      },
    },
  }, basePath, issues);
  if (candidate?.type === 'worldbook') {
    appendWorldbookPublishIssues(candidate, basePath, issues);
  }
  return candidate ? Object.freeze({ path: basePath, candidate }) : null;
}

function canonicalRegexId(
  value: string | undefined,
  path: string,
  issues: TavernJsonImportIssueCollector,
): string | null {
  if (!value) {
    issues.add(issue(
      'warning',
      'identity-reassigned',
      path,
      'Regex 缺少 ID，导入时将由 Workshop 分配新的 UUID。',
    ));
    return null;
  }
  const lowercase = value.toLowerCase();
  if (!z.uuidv4().safeParse(lowercase).success) {
    issues.add(issue(
      'warning',
      'identity-reassigned',
      path,
      'Regex ID 不是 UUIDv4，导入时将由 Workshop 分配新的 UUID。',
    ));
    return null;
  }
  if (lowercase !== value) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      path,
      'Regex UUID 将转换为 Workshop 使用的小写形式。',
    ));
  }
  return lowercase;
}

function normalizeRegexPlacement(
  input: readonly number[],
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): Readonly<{ placement: number[]; markdownOnly: boolean; promptOnly: boolean }> | null {
  let placement = [...input];
  let markdownOnly = false;
  let promptOnly = false;
  if (placement.includes(0)) {
    placement = placement.length === 1
      ? [1, 2, 3, 5, 6]
      : placement.filter((value) => value !== 0);
    markdownOnly = true;
    promptOnly = true;
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'placement'),
      'legacy placement 0 将按 SillyTavern 规则迁移为 display/prompt 目标。',
    ));
  }
  if (placement.includes(4)) {
    placement = placement.length === 1
      ? [3]
      : placement.filter((value) => value !== 4);
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'placement'),
      'legacy placement 4 将按 SillyTavern 规则迁移到 slash-command 语义。',
    ));
  }
  const invalidIndex = placement.findIndex((value) => !REGEX_PLACEMENTS.has(value));
  if (invalidIndex !== -1) {
    issues.add(issue(
      'error',
      'field-invalid',
      pointer(basePath, 'placement', invalidIndex),
      'Regex placement 不在当前 SillyTavern 支持范围内。',
    ));
    return null;
  }
  const normalized = [...new Set(placement)].sort((left, right) => left - right);
  if (
    normalized.length !== placement.length
    || normalized.some((value, index) => value !== placement[index])
  ) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'placement'),
      'Regex placement 将去重并按 Workshop 顺序排列。',
    ));
  }
  return { placement: normalized, markdownOnly, promptOnly };
}

function parseRegexEntry(
  rawInput: unknown,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): LocatedCandidate | null {
  const parsed = tavernRegexSchema.safeParse(rawInput);
  if (!parsed.success) {
    appendZodIssues(parsed.error, basePath, issues);
    return null;
  }
  const raw = parsed.data;
  appendUnsupportedFields(
    isRecord(rawInput) ? rawInput : {},
    REGEX_FIELDS,
    basePath,
    issues,
  );
  const normalizedPlacement = normalizeRegexPlacement(raw.placement, basePath, issues);
  if (!normalizedPlacement) return null;
  const sourceId = canonicalRegexId(raw.id, pointer(basePath, 'id'), issues);
  const scriptName = normalizeText(raw.scriptName, pointer(basePath, 'scriptName'), issues);
  const findRegex = normalizeText(raw.findRegex, pointer(basePath, 'findRegex'), issues);
  const candidate = appendCandidateIssues({
    type: 'regex',
    sourceId,
    content: {
      scriptName,
      findRegex,
      replaceString: normalizeText(
        raw.replaceString,
        pointer(basePath, 'replaceString'),
        issues,
      ),
      trimStrings: normalizeTextList(
        raw.trimStrings,
        pointer(basePath, 'trimStrings'),
        issues,
      ),
      placement: normalizedPlacement.placement,
      disabled: raw.disabled,
      markdownOnly: raw.markdownOnly || normalizedPlacement.markdownOnly,
      promptOnly: raw.promptOnly || normalizedPlacement.promptOnly,
      runOnEdit: raw.runOnEdit,
      substituteRegex: raw.substituteRegex,
      minDepth: raw.minDepth,
      maxDepth: raw.maxDepth,
    },
  }, basePath, issues);
  if (candidate?.type === 'regex') {
    appendRegexPublishIssues(candidate, basePath, issues);
  }
  return candidate ? Object.freeze({ path: basePath, candidate }) : null;
}

function appendIdentityIssues(
  candidates: readonly LocatedCandidate[],
  options: TavernJsonImportParseOptions,
  issues: TavernJsonImportIssueCollector,
): void {
  const existingWorldbookIds = new Set<number>();
  const existingRegexIds = new Set<string>();
  if (options.mode === 'append') {
    for (const entry of options.existingEntries) {
      if (entry.type === 'regex' && typeof entry.localId === 'string') {
        existingRegexIds.add(entry.localId);
      } else if (entry.type !== 'regex' && typeof entry.localId === 'number') {
        existingWorldbookIds.add(entry.localId);
      }
    }
  }
  const sourceWorldbookIds = new Set<number>();
  const sourceRegexIds = new Set<string>();
  for (const { candidate, path } of candidates) {
    if (candidate.type === 'worldbook') {
      const sourceId = candidate.sourceId;
      if (sourceWorldbookIds.has(sourceId)) {
        issues.add(issue(
          'warning',
          'identity-conflict',
          pointer(path, 'uid'),
          `Tavern UID ${sourceId} 在来源内重复，此条目将由 Workshop 重新分配 ID。`,
        ));
      }
      if (existingWorldbookIds.has(sourceId)) {
        issues.add(issue(
          'warning',
          'identity-conflict',
          pointer(path, 'uid'),
          `Tavern UID ${sourceId} 与当前草稿冲突，此条目将由 Workshop 重新分配 ID。`,
        ));
      }
      sourceWorldbookIds.add(sourceId);
      continue;
    }
    const sourceId = candidate.sourceId;
    if (sourceId === null) continue;
    if (sourceRegexIds.has(sourceId)) {
      issues.add(issue(
        'warning',
        'identity-conflict',
        pointer(path, 'id'),
        `Regex ID ${sourceId} 在来源内重复，此条目将由 Workshop 重新分配 ID。`,
      ));
    }
    if (existingRegexIds.has(sourceId)) {
      issues.add(issue(
        'warning',
        'identity-conflict',
        pointer(path, 'id'),
        `Regex ID ${sourceId} 与当前草稿冲突，此条目将由 Workshop 重新分配 ID。`,
      ));
    }
    sourceRegexIds.add(sourceId);
  }
}

function syntaxIssue(text: string, error: unknown): TavernJsonImportIssue {
  const message = error instanceof Error ? error.message : '';
  const lineColumn = /line\s+(\d+)\s+column\s+(\d+)/iu.exec(message);
  let line = error instanceof WorkshopBoundedJsonError && error.line !== undefined
    ? error.line
    : lineColumn ? Number(lineColumn[1]) : 0;
  let column = error instanceof WorkshopBoundedJsonError && error.column !== undefined
    ? error.column
    : lineColumn ? Number(lineColumn[2]) : 0;
  if (line === 0) {
    const positionMatch = /position\s+(\d+)/iu.exec(message);
    const position = positionMatch ? Number(positionMatch[1]) : text.length;
    const before = text.slice(0, Math.max(0, Math.min(position, text.length)));
    const lines = before.split('\n');
    line = lines.length;
    column = (lines.at(-1)?.length ?? 0) + 1;
  }
  return issue(
    'error',
    'json-syntax',
    '',
    `JSON 格式错误（第 ${line} 行，第 ${column} 列）。`,
  );
}

function boundedJsonIssue(text: string, error: unknown): TavernJsonImportIssue {
  if (!(error instanceof WorkshopBoundedJsonError)) return syntaxIssue(text, error);
  const path = error.path === undefined ? '' : pointer('', ...error.path);
  const locationText = error.line === undefined || error.column === undefined
    ? ''
    : `（第 ${error.line} 行，第 ${error.column} 列）`;
  if (error.code === 'input-bytes-exceeded') {
    return issue('error', 'source-too-large', '', 'Tavern JSON 超过 16 MiB 导入上限。');
  }
  if (error.code === 'duplicate-key') {
    return issue(
      'error',
      'duplicate-key',
      path,
      `JSON 对象包含重复字段${locationText}，为避免静默覆盖数据，已阻止导入。`,
    );
  }
  if (error.code === 'nesting-depth-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `JSON 嵌套深度超过 32 层上限${locationText}。`,
    );
  }
  if (error.code === 'node-limit-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `JSON 节点数量超过 200,000 个上限${locationText}。`,
    );
  }
  if (error.code === 'string-bytes-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `单个 JSON 字符串超过 4 MiB 上限${locationText}。`,
    );
  }
  return syntaxIssue(text, error);
}

function exceedsSerializedCandidateBudget(
  candidates: readonly TavernJsonImportEntryCandidateV1[],
): boolean {
  let bytes = 2; // JSON array brackets.
  for (const [index, candidate] of candidates.entries()) {
    const serialized = JSON.stringify(candidate);
    bytes += utf8Encoder.encode(serialized).byteLength + (index === 0 ? 0 : 1);
    if (bytes > WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES) return true;
  }
  return false;
}

function buildPreview(
  format: TavernJsonImportFormat,
  located: readonly LocatedCandidate[],
  options: TavernJsonImportParseOptions,
  issues: TavernJsonImportIssueCollector,
): TavernJsonImportPreview {
  appendIdentityIssues(located, options, issues);
  const mapped = located.map(({ candidate }) => candidate);
  if (!issues.hasErrors && exceedsSerializedCandidateBudget(mapped)) {
    issues.add(issue(
      'error',
      'resource-limit',
      '',
      '转换后的 Workshop 导入内容超过 20 MiB 命令上限。',
    ));
  }
  const hasErrors = issues.hasErrors;
  const previewIssues = issues.snapshot();
  const counts = Object.freeze({
    total: mapped.length,
    worldbook: mapped.filter(({ type }) => type === 'worldbook').length,
    regex: mapped.filter(({ type }) => type === 'regex').length,
  });
  return Object.freeze({
    format,
    entries: Object.freeze(hasErrors ? [] : mapped),
    counts,
    issues: previewIssues,
    canImport: !hasErrors && mapped.length > 0,
  });
}

export function parseTavernJsonImport(
  text: string,
  options: TavernJsonImportParseOptions,
): TavernJsonImportPreview {
  tavernJsonImportModeSchemaV1.parse(options.mode);
  const utf8Bytes = utf8Encoder.encode(text).byteLength;
  if (utf8Bytes > WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES) {
    return emptyPreview([issue(
      'error',
      'source-too-large',
      '',
      'Tavern JSON 超过 16 MiB 导入上限。',
    )]);
  }
  if (text.trim().length === 0) {
    return emptyPreview([issue('error', 'collection-empty', '', '请提供 Tavern JSON 内容。')]);
  }

  let root: unknown;
  try {
    root = decodeWorkshopBoundedJsonText(
      text,
      WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
      utf8Bytes,
    ).value;
  } catch (error) {
    return emptyPreview([boundedJsonIssue(text, error)]);
  }

  const issues = new TavernJsonImportIssueCollector();
  if (isRecord(root) && Object.hasOwn(root, 'entries')) {
    if (!isRecord(root.entries)) {
      return emptyPreview([issue(
        'error',
        'unsupported-root',
        '/entries',
        '世界书 entries 必须是 Tavern UID 到条目对象的 record。',
      )]);
    }
    const rawEntries = Object.entries(root.entries);
    if (rawEntries.length === 0) {
      return emptyPreview([issue('error', 'collection-empty', '/entries', '世界书中没有可导入条目。')]);
    }
    if (rawEntries.length > WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES) {
      return emptyPreview([issue(
        'error',
        'collection-too-large',
        '/entries',
        '世界书条目数量超过 4,096 个导入上限。',
      )]);
    }
    for (const [field, value] of Object.entries(root)) {
      if (field === 'entries' || !meaningful(value)) continue;
      issues.add(issue(
        'warning',
        'unsupported-field',
        pointer('', field),
        '世界书顶层元数据不会生成 Workshop 条目。',
      ));
    }
    const located = rawEntries.flatMap(([recordKey, rawEntry]) => {
      const basePath = pointer('/entries', recordKey);
      const candidate = parseWorldbookEntry(rawEntry, recordKey, basePath, issues);
      return candidate ? [candidate] : [];
    });
    return buildPreview('worldbook', located, options, issues);
  }

  if (Array.isArray(root)) {
    if (root.length === 0) {
      return emptyPreview([issue('error', 'collection-empty', '', 'Regex 导出中没有可导入脚本。')]);
    }
    if (root.length > WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES) {
      return emptyPreview([issue(
        'error',
        'collection-too-large',
        '',
        'Regex 数量超过 4,096 个导入上限。',
      )]);
    }
    const located = root.flatMap((rawRegex, index) => {
      const basePath = pointer('', index);
      const candidate = parseRegexEntry(rawRegex, basePath, issues);
      return candidate ? [candidate] : [];
    });
    return buildPreview('regex-batch', located, options, issues);
  }

  if (
    isRecord(root)
    && (
      Object.hasOwn(root, 'scriptName')
      || Object.hasOwn(root, 'findRegex')
      || Object.hasOwn(root, 'placement')
    )
  ) {
    const candidate = parseRegexEntry(root, '', issues);
    return buildPreview('regex-single', candidate ? [candidate] : [], options, issues);
  }

  return emptyPreview([issue(
    'error',
    'unsupported-root',
    '',
    '顶层结构不是受支持的 SillyTavern 世界书或 Regex 导出。',
  )]);
}
