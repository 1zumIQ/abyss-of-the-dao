import { z } from 'zod';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';

import {
  WorkshopBoundedJsonError,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  decodeWorkshopBoundedJsonText,
  draftRegexEntrySchemaV1,
  draftScriptEntrySchemaV1,
  draftWorldbookEntrySchemaV1,
  workshopJsonDiagnosticPathSegment,
  type DraftEntryV3,
} from '@daoyuan/domain/mod-content';
import {
  TAVERN_HELPER_SCRIPT_EXPORT_FIELDS_V1,
  parseTavernHelperScriptExportV1,
} from '@daoyuan/domain/tavern/helper-script';
import { tavernJsonImportEntryRuleset } from '@daoyuan/rules/entry';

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

/**
 * V2 adds one native Tavern Helper script. Its host ID is not part of the
 * candidate: it is a locator, never a Workshop identity or ownership proof.
 */
export const tavernJsonImportEntryCandidateSchemaV2 = z.discriminatedUnion('type', [
  ...tavernJsonImportEntryCandidateSchemaV1.options,
  z.strictObject({
    type: z.literal('script'),
    content: draftScriptEntrySchemaV1,
  }),
]);

export type TavernJsonImportEntryCandidateV2 = z.infer<
  typeof tavernJsonImportEntryCandidateSchemaV2
>;

/**
 * Tavern uses the Worldbook memo as its visible label, while Workshop keeps
 * that memo verbatim and projects a separate Draft display name. Keep this
 * derivation beside the import candidate contract so preview and mutation
 * cannot disagree about which candidate produces a valid Draft entry.
 */
export function deriveTavernWorldbookImportDisplayName(comment: string): string {
  const name = comment.trim();
  if (name.length <= WORKSHOP_IMAGE_NAME_MAX_LENGTH) return name;
  // Long memos, including extension-managed metadata, stay verbatim in the
  // Worldbook comment; only the separate display name keeps a whole-code-point
  // prefix that fits the entity name capacity.
  let prefix = '';
  for (const character of name) {
    if (prefix.length + character.length > WORKSHOP_IMAGE_NAME_MAX_LENGTH) break;
    prefix += character;
  }
  return prefix.trimEnd();
}

type TavernJsonImportFormat = 'worldbook' | 'regex-single' | 'regex-batch' | 'script-single';
type TavernJsonImportIssueCode =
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

type TavernJsonImportIssue = Readonly<{
  severity: 'error' | 'warning';
  code: TavernJsonImportIssueCode;
  path: string;
  message: string;
}>;

export type TavernJsonImportExistingEntry = Readonly<{
  type: DraftEntryV3['type'];
  localId: string | number | null;
}>;

export type TavernJsonImportPreview = Readonly<{
  format: TavernJsonImportFormat | null;
  entries: readonly TavernJsonImportEntryCandidateV2[];
  counts: Readonly<{ total: number; worldbook: number; regex: number; script: number }>;
  issues: readonly TavernJsonImportIssue[];
  canImport: boolean;
}>;

type TavernJsonImportParseOptions = Readonly<{
  mode: TavernJsonImportModeV1;
  existingEntries: readonly TavernJsonImportExistingEntry[];
  /** The Editor's script availability; when closed (the default), script JSON is unsupported. */
  scriptEditingEnabled?: boolean;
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
  candidate: TavernJsonImportEntryCandidateV2;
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
      ? `${this.#omittedErrors} additional import errors and ${this.#omittedWarnings} conversion warnings are not shown.`
      : `${this.#omittedWarnings} additional conversion warnings are not shown.`;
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
    counts: Object.freeze({ total: 0, worldbook: 0, regex: 0, script: 0 }),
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
      'The text contains Unicode characters that cannot be saved safely.',
    ));
    return value;
  }
  const normalized = value.replaceAll(/\r\n?/gu, '\n').normalize('NFC');
  if (normalized !== value) {
    issues.add(issue(
      'warning',
      'text-normalized',
      path,
      'The text will be normalized to LF line endings and NFC Unicode as required by Workshop.',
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
        ? 'The field type does not match a supported Tavern export format.'
        : 'The field value cannot be converted into a Workshop entry.',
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
      'This Tavern field has no corresponding Workshop entry field and will not be imported.',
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
      'This Tavern extension has no corresponding Workshop meaning and will not be imported.',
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
      'Tavern character filters have no corresponding Workshop entry meaning and will not be imported.',
    ));
  }
}

function importedDraftEntry(candidate: TavernJsonImportEntryCandidateV2): DraftEntryV3 {
  if (candidate.type === 'script') return candidate;
  return candidate.type === 'worldbook'
    ? {
      type: 'worldbook',
      content: {
        displayName: deriveTavernWorldbookImportDisplayName(
          candidate.content.worldbook.comment,
        ),
        images: [],
        worldbook: {
          id: candidate.sourceId,
          ...candidate.content.worldbook,
        },
      },
    }
    : {
      type: 'regex',
      content: {
        id: candidate.sourceId ?? FALLBACK_REGEX_ID,
        ...candidate.content,
      },
    };
}

function appendCandidateIssues(
  candidate: unknown,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): TavernJsonImportEntryCandidateV2 | null {
  const parsed = tavernJsonImportEntryCandidateSchemaV2.safeParse(candidate);
  if (!parsed.success) {
    appendZodIssues(parsed.error, basePath, issues);
    return null;
  }
  const fullEntry = importedDraftEntry(parsed.data);
  try {
    requireWorkshopAuthoringEntrySize(fullEntry);
  } catch {
    issues.add(issue(
      'error',
      'field-invalid',
      basePath,
      'The converted Workshop entry exceeds the 1 MiB limit.',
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

function worldbookPublishIssuePath(basePath: string, rawPath: readonly PropertyKey[]): string {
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

function appendEntryPublishIssues(
  candidate: TavernJsonImportEntryCandidateV2,
  basePath: string,
  issues: TavernJsonImportIssueCollector,
): void {
  const entry = importedDraftEntry(candidate);
  if (entry.type === 'worldbook') {
    // Tavern's legacy 1 means the same enabled recursion behavior as true.
    // Keep the candidate itself intact; only adapt the strict publication check.
    const extensions = entry.content.worldbook.extensions;
    entry.content.worldbook.extensions = {
      ...extensions,
      delay_until_recursion: extensions.delay_until_recursion === 1
        ? true
        : extensions.delay_until_recursion,
    };
  }
  const result = runRulesetSync(tavernJsonImportEntryRuleset, entry);
  const reportedSchemaPaths = new Set<string>();
  for (const ruleResult of result.results) {
    for (const finding of ruleResult.findings) {
      const contentPath = finding.path.slice(1);
      const path = entry.type === 'worldbook'
        ? worldbookPublishIssuePath(basePath, contentPath)
        : zodIssuePath(basePath, contentPath);
      if (finding.schemaIssue) {
        if (reportedSchemaPaths.has(path)) continue;
        reportedSchemaPaths.add(path);
      }
      issues.add(issue(
        ruleResult.severity === 'warning' ? 'warning' : 'error',
        finding.schemaIssue ? 'field-invalid' : 'installation-incompatible',
        path,
        finding.schemaIssue
          ? 'This field can be saved in a draft but must be adjusted after import to meet Workshop publication requirements.'
          : finding.message,
      ));
    }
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
        'The worldbook entry has no valid Tavern UID, and its record key cannot restore the identity.',
      ));
      return null;
    }
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'uid'),
      'The entry has no uid. Its worldbook record key will be used as the Tavern UID.',
    ));
    return validKeyId;
  }
  if (validKeyId !== null && validKeyId !== rawUid) {
    issues.add(issue(
      'warning',
      'field-conflict',
      pointer(basePath, 'uid'),
      `Record key ${validKeyId} differs from uid ${rawUid}; uid takes precedence.`,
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
    'Nonpositive Tavern timed effects will be treated as unset according to SillyTavern semantics.',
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
      'Workshop does not preserve inherited Tavern global group scoring; it will be disabled.',
    ));
  }

  const comment = normalizeText(raw.comment, pointer(basePath, 'comment'), issues);
  const content = normalizeText(raw.content, pointer(basePath, 'content'), issues);
  const displayName = deriveTavernWorldbookImportDisplayName(comment);
  if (displayName !== comment.trim()) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'comment'),
      `Workshop entry names keep the first ${WORKSHOP_IMAGE_NAME_MAX_LENGTH} characters of long Tavern memos; the original memo is preserved.`,
    ));
  } else if (displayName !== comment) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      pointer(basePath, 'comment'),
      'Workshop entry names trim leading and trailing whitespace from Tavern memos; the original memo is preserved.',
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
    appendEntryPublishIssues(candidate, basePath, issues);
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
      'The regex has no ID. Workshop will assign a new UUID during import.',
    ));
    return null;
  }
  const lowercase = value.toLowerCase();
  if (!z.uuidv4().safeParse(lowercase).success) {
    issues.add(issue(
      'warning',
      'identity-reassigned',
      path,
      'The regex ID is not a UUIDv4. Workshop will assign a new UUID during import.',
    ));
    return null;
  }
  if (lowercase !== value) {
    issues.add(issue(
      'warning',
      'compatibility-conversion',
      path,
      'The regex UUID will be normalized to lowercase for Workshop.',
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
      'Legacy placement 0 will be migrated to display/prompt targets according to SillyTavern rules.',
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
      'Legacy placement 4 will be migrated to slash-command behavior according to SillyTavern rules.',
    ));
  }
  const invalidIndex = placement.findIndex((value) => !REGEX_PLACEMENTS.has(value));
  if (invalidIndex !== -1) {
    issues.add(issue(
      'error',
      'field-invalid',
      pointer(basePath, 'placement', invalidIndex),
      'The regex placement is not supported by the current SillyTavern version.',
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
      'Regex placements will be deduplicated and sorted in Workshop order.',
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
    appendEntryPublishIssues(candidate, basePath, issues);
  }
  return candidate ? Object.freeze({ path: basePath, candidate }) : null;
}

/**
 * Script code keeps its exact meaning. Line endings are normalized as the
 * host's HTML parser does when it embeds the code, and the change is shown
 * before import. NFC normalization could change string literals and
 * identifiers, so non-NFC code is rejected instead of rewritten.
 */
const SCRIPT_BUTTON_SETTINGS_FIELDS: ReadonlySet<string> = new Set(['enabled', 'buttons']);
const SCRIPT_BUTTON_FIELDS: ReadonlySet<string> = new Set(['name', 'visible']);
const SCRIPT_EXPORT_WITH_FIELDS: ReadonlySet<string> = new Set(['data', 'button']);

function normalizeScriptCode(
  value: string,
  path: string,
  issues: TavernJsonImportIssueCollector,
): string {
  if (!isWellFormedUnicode(value)) {
    issues.add(issue(
      'error',
      'field-invalid',
      path,
      'The code contains Unicode characters that cannot be saved safely.',
    ));
    return value;
  }
  const lineFeeds = value.replaceAll(/\r\n?/gu, '\n');
  if (lineFeeds.normalize('NFC') !== lineFeeds) {
    issues.add(issue(
      'error',
      'field-invalid',
      path,
      'The code is not in Unicode NFC form. Workshop does not rewrite code; convert it to NFC or escape the affected characters before importing.',
    ));
    return lineFeeds;
  }
  if (lineFeeds !== value) {
    issues.add(issue(
      'warning',
      'text-normalized',
      path,
      'The code will use LF line endings, as Tavern Helper\'s HTML embedding already does; no other code changes.',
    ));
  }
  return lineFeeds;
}

function parseScriptEntry(
  root: Readonly<Record<string, unknown>>,
  options: TavernJsonImportParseOptions,
  issues: TavernJsonImportIssueCollector,
): TavernJsonImportPreview {
  if (!options.scriptEditingEnabled) {
    return emptyPreview([issue(
      'error',
      'unsupported-root',
      '',
      'Tavern Helper script import is not available in this editor.',
    )]);
  }
  const parsed = parseTavernHelperScriptExportV1(root);
  if (!parsed.success) {
    const { reason, path } = parsed.failure;
    return emptyPreview([reason === 'folder'
      ? issue(
        'error',
        'unsupported-root',
        pointer('', 'type'),
        'Tavern Helper script folders cannot be imported. Export and import each script separately.',
      )
      : issue(
        'error',
        'field-invalid',
        pointer('', ...path),
        'The field type does not match the Tavern Helper script export format.',
      )]);
  }
  const { script } = parsed;
  // The native schema strips unknown members at every level; report each one
  // so nothing an author wrote disappears without a visible issue.
  const reportUnknownFields = (
    value: unknown,
    known: ReadonlySet<string>,
    path: string,
  ) => {
    if (!isRecord(value)) return;
    for (const [field, member] of Object.entries(value)) {
      if (known.has(field) || !meaningful(member)) continue;
      issues.add(issue(
        'warning',
        'unsupported-field',
        pointer(path, field),
        'This field is not part of a Tavern Helper script and will not be imported.',
      ));
    }
  };
  reportUnknownFields(root, TAVERN_HELPER_SCRIPT_EXPORT_FIELDS_V1, '');
  reportUnknownFields(root.button, SCRIPT_BUTTON_SETTINGS_FIELDS, pointer('', 'button'));
  if (isRecord(root.button) && Array.isArray(root.button.buttons)) {
    root.button.buttons.forEach((button, index) => reportUnknownFields(
      button,
      SCRIPT_BUTTON_FIELDS,
      pointer('', 'button', 'buttons', index),
    ));
  }
  reportUnknownFields(root.export_with, SCRIPT_EXPORT_WITH_FIELDS, pointer('', 'export_with'));
  const candidate = appendCandidateIssues({
    type: 'script',
    content: {
      name: normalizeText(script.name, pointer('', 'name'), issues),
      enabled: script.enabled,
      content: normalizeScriptCode(script.content, pointer('', 'content'), issues),
      info: normalizeText(script.info, pointer('', 'info'), issues),
      button: {
        enabled: script.button.enabled,
        buttons: script.button.buttons.map((button, index) => ({
          name: normalizeText(button.name, pointer('', 'button', 'buttons', index, 'name'), issues),
          visible: button.visible,
        })),
      },
      data: script.data,
      export_with: script.export_with,
    },
  }, '', issues);
  if (candidate?.type === 'script') appendEntryPublishIssues(candidate, '', issues);
  return buildPreview(
    'script-single',
    candidate ? [Object.freeze({ path: '', candidate })] : [],
    options,
    issues,
  );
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
          `Tavern UID ${sourceId} is duplicated in the source. Workshop will assign a new ID to this entry.`,
        ));
      }
      if (existingWorldbookIds.has(sourceId)) {
        issues.add(issue(
          'warning',
          'identity-conflict',
          pointer(path, 'uid'),
          `Tavern UID ${sourceId} conflicts with the current draft. Workshop will assign a new ID to this entry.`,
        ));
      }
      sourceWorldbookIds.add(sourceId);
      continue;
    }
    if (candidate.type === 'script') continue;
    const sourceId = candidate.sourceId;
    if (sourceId === null) continue;
    if (sourceRegexIds.has(sourceId)) {
      issues.add(issue(
        'warning',
        'identity-conflict',
        pointer(path, 'id'),
        `Regex ID ${sourceId} is duplicated in the source. Workshop will assign a new ID to this entry.`,
      ));
    }
    if (existingRegexIds.has(sourceId)) {
      issues.add(issue(
        'warning',
        'identity-conflict',
        pointer(path, 'id'),
        `Regex ID ${sourceId} conflicts with the current draft. Workshop will assign a new ID to this entry.`,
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
    `Invalid JSON at line ${line}, column ${column}.`,
  );
}

function boundedJsonIssue(text: string, error: unknown): TavernJsonImportIssue {
  if (!(error instanceof WorkshopBoundedJsonError)) return syntaxIssue(text, error);
  const path = error.path === undefined ? '' : pointer('', ...error.path);
  const locationText = error.line === undefined || error.column === undefined
    ? ''
    : ` at line ${error.line}, column ${error.column}`;
  if (error.code === 'input-bytes-exceeded') {
    return issue('error', 'source-too-large', '', 'Tavern JSON exceeds the 16 MiB import limit.');
  }
  if (error.code === 'duplicate-key') {
    return issue(
      'error',
      'duplicate-key',
      path,
      `The JSON object contains duplicate fields${locationText}. Import was blocked to prevent silent data loss.`,
    );
  }
  if (error.code === 'nesting-depth-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `JSON nesting exceeds the limit of 32 levels${locationText}.`,
    );
  }
  if (error.code === 'node-limit-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `The JSON node count exceeds the limit of 200,000${locationText}.`,
    );
  }
  if (error.code === 'string-bytes-exceeded') {
    return issue(
      'error',
      'resource-limit',
      path,
      `A JSON string exceeds the 4 MiB limit${locationText}.`,
    );
  }
  return syntaxIssue(text, error);
}

function exceedsSerializedCandidateBudget(
  candidates: readonly TavernJsonImportEntryCandidateV2[],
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
      'The converted Workshop import exceeds the 20 MiB command limit.',
    ));
  }
  const hasErrors = issues.hasErrors;
  const previewIssues = issues.snapshot();
  const counts = Object.freeze({
    total: mapped.length,
    worldbook: mapped.filter(({ type }) => type === 'worldbook').length,
    regex: mapped.filter(({ type }) => type === 'regex').length,
    script: mapped.filter(({ type }) => type === 'script').length,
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
      'Tavern JSON exceeds the 16 MiB import limit.',
    )]);
  }
  if (text.trim().length === 0) {
    return emptyPreview([issue('error', 'collection-empty', '', 'Provide Tavern JSON content.')]);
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
        'Worldbook entries must be a record mapping Tavern UIDs to entry objects.',
      )]);
    }
    const rawEntries = Object.entries(root.entries);
    if (rawEntries.length === 0) {
      return emptyPreview([issue('error', 'collection-empty', '/entries', 'The worldbook contains no importable entries.')]);
    }
    if (rawEntries.length > WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES) {
      return emptyPreview([issue(
        'error',
        'collection-too-large',
        '/entries',
        'The worldbook entry count exceeds the import limit of 4,096.',
      )]);
    }
    for (const [field, value] of Object.entries(root)) {
      if (field === 'entries' || !meaningful(value)) continue;
      issues.add(issue(
        'warning',
        'unsupported-field',
        pointer('', field),
        'Top-level worldbook metadata does not create Workshop entries.',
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
      return emptyPreview([issue('error', 'collection-empty', '', 'The regex export contains no importable scripts.')]);
    }
    if (root.length > WORKSHOP_TAVERN_JSON_IMPORT_MAX_ENTRIES) {
      return emptyPreview([issue(
        'error',
        'collection-too-large',
        '',
        'The regex count exceeds the import limit of 4,096.',
      )]);
    }
    const located = root.flatMap((rawRegex, index) => {
      const basePath = pointer('', index);
      const candidate = parseRegexEntry(rawRegex, basePath, issues);
      return candidate ? [candidate] : [];
    });
    return buildPreview('regex-batch', located, options, issues);
  }

  // One native object at a time: a script, or a folder that is refused.
  if (isRecord(root) && (root.type === 'script' || root.type === 'folder')) {
    return parseScriptEntry(root, options, issues);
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
    'The top-level structure is not a supported SillyTavern worldbook, regex or Tavern Helper script export.',
  )]);
}
