import { CARD_MANIFEST_CORE_VERSIONS, getCardManifestCoreVersionLineage } from '@daoyuan/content/versioning/cards';
import {
  companionFieldsSchema, companionSchema,
  openingPresetDataSchema, openingUniqueNames, protagonistFieldsSchema,
  type Companion, type Fortune, type Mode, type OpeningPartialValues,
  type OpeningPresetData, type Technique,
  validateOpeningFirstText,
} from '@daoyuan/domain/opening/contracts';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import {
  createOpeningDraft, createOpeningRandomState, OPENING_SPIRIT_ROOT_MAX_ROLLS, openingDraftSchema, sameOpeningFortuneCandidate,
  type OpeningDraft,
} from '@daoyuan/domain/opening/draft';
import { OpeningRuleError, openingSchemaIssueCode, type OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import { sameParsedJson } from '@daoyuan/schema/canonical-json';

type ModeRules = Readonly<{
  spiritRootRolls: number;
  /** null: unlimited. */
  fortuneRolls: number | null;
  manualFortunes: boolean; companions: boolean; cheat: boolean; customSelection: boolean;
  /** The realms a protagonist may start in; null: any. */
  realms: readonly string[] | null;
}>;
const OPENING_MODE_RULES: Readonly<Record<Mode, ModeRules>> = Object.freeze({
  simple: { spiritRootRolls: 0, fortuneRolls: null, manualFortunes: true, companions: true, cheat: true, customSelection: true, realms: null },
  normal: { spiritRootRolls: 10, fortuneRolls: 10, manualFortunes: false, companions: false, cheat: true, customSelection: false, realms: ['未修炼', '练气一层', '筑基初期'] },
  hard: { spiritRootRolls: 3, fortuneRolls: 5, manualFortunes: false, companions: false, cheat: false, customSelection: false, realms: ['未修炼'] },
});
const EXPANDED_OPENING_CORE_VERSIONS: ReadonlySet<string> = new Set(
  CARD_MANIFEST_CORE_VERSIONS.filter((version) => getCardManifestCoreVersionLineage(version).includes('5.7.0')),
);

/**
 * Whether a card has the opening 5.7.0 introduced: more rolls, batches, mixed
 * fortunes and spirit stones in place of the crafting records. A card that
 * inherits from 5.7.0 keeps it; an unknown version takes the earlier rules.
 */
export function hasExpandedOpening(coreVersion: string | undefined): boolean {
  return coreVersion !== undefined && EXPANDED_OPENING_CORE_VERSIONS.has(coreVersion);
}

export function openingModeRules(mode: Mode, coreVersion?: string) {
  const base = OPENING_MODE_RULES[mode];
  const expanded = hasExpandedOpening(coreVersion);
  return {
    ...base,
    spiritRootRolls: !expanded || mode === 'simple' ? base.spiritRootRolls : mode === 'normal' ? OPENING_SPIRIT_ROOT_MAX_ROLLS : 5,
    cheat: base.cheat || expanded,
    batchRoots: expanded && mode !== 'hard',
    mixedFortunes: expanded && mode === 'hard',
  };
}

/** A simple-mode batch is a free choice. Normal mode can spend ten rolls together once. */
export function canRollOpeningRoots(
  { mode, random }: Pick<OpeningDraft, 'mode' | 'random'>,
  coreVersion: string,
  count: 1 | 10 | 100,
): boolean {
  const rules = openingModeRules(mode, coreVersion);
  if (mode === 'simple') return rules.batchRoots;
  if (random.spiritRootRolls + count > rules.spiritRootRolls) return false;
  return count === 1 || (count === 10 && rules.batchRoots && !random.spiritRootTenUsed);
}

/** The fortune draws a draft has left; null when its mode does not limit them. */
export function openingFortuneRollsLeft({ mode, random }: Pick<OpeningDraft, 'mode' | 'random'>): number | null {
  const limit = OPENING_MODE_RULES[mode].fortuneRolls;
  return limit === null ? null : limit - random.fortuneRolls;
}

/** Older hard-mode draws add five extra candidates. A mixed draw uses five slots in total. */
export function openingFortuneCandidateLimit(
  { mode, random }: Pick<OpeningDraft, 'mode' | 'random'>,
  coreVersion?: string,
) {
  return mode === 'hard' && (!random.ero || openingModeRules(mode, coreVersion).mixedFortunes) ? 5 : 10;
}

export type OpeningIssue = { field: string; code: OpeningIssueCode };
export type OpeningConflict = {
  id: string; field: string; name: string; existing: Fortune | Technique | Companion; incoming: unknown;
};
export type OpeningApplyOptions = {
  companionIndex?: number;
  resolutions?: Readonly<Record<string, 'keep' | 'replace'>>;
};
export type OpeningApplyResult = {
  draft: OpeningDraft;
  changed: boolean;
  previous: OpeningDraft | null;
  applied: string[];
  skipped: OpeningIssue[];
  conflicts: OpeningConflict[];
};

function clone<T>(value: T): T { return structuredClone(value); }
function realmAllowed(mode: Mode, realm: string): boolean {
  const { realms } = OPENING_MODE_RULES[mode];
  return realms === null || realms.includes(realm);
}

function finish(current: OpeningDraft, next: OpeningDraft, applied: string[], skipped: OpeningIssue[], conflicts: OpeningConflict[], options: OpeningApplyOptions): OpeningApplyResult {
  const unresolved = conflicts.some((conflict) => !options.resolutions?.[conflict.id]);
  const changed = !unresolved && !sameParsedJson(current, next);
  return { draft: changed ? next : current, changed, previous: changed ? clone(current) : null, applied: changed ? applied : [], skipped, conflicts };
}

/** Build an atomic proposal. Pending conflicts never change the returned current draft. */
export function applyOpeningPreset(current: OpeningDraft, input: OpeningPresetData, options: OpeningApplyOptions = {}): OpeningApplyResult {
  return applyParsedPreset(current, openingPresetDataSchema.parse(input), options);
}

function applyParsedPreset(current: OpeningDraft, preset: OpeningPresetData, options: OpeningApplyOptions): OpeningApplyResult {
  const complete = preset.scope === 'complete';
  const next = complete ? createOpeningDraft(preset.values.mode) : clone(current);
  const values = preset.values;
  const rules = OPENING_MODE_RULES[next.mode];
  const applied: string[] = complete ? ['complete'] : [];
  const skipped: OpeningIssue[] = [];
  const conflicts: OpeningConflict[] = [];
  const skip = (field: string, code: OpeningIssueCode) => skipped.push({ field, code });
  const append = <T extends Fortune | Companion>(field: string, existing: T[], incoming: readonly T[]): T[] => {
    const result = [...existing];
    for (const item of incoming) {
      const index = result.findIndex((old) => old.name.trim() === item.name.trim());
      if (index < 0) { result.push(clone(item)); applied.push(field); continue; }
      const id = `${field}:${item.name}`;
      conflicts.push({ id, field, name: item.name, existing: result[index]!, incoming: item });
      if (options.resolutions?.[id] === 'replace') { result[index] = clone(item); applied.push(field); }
    }
    return result;
  };
  if (values.protagonist) {
    const profile = values.protagonist;
    const scalarFields = ['name', 'gender', 'race', 'appearance', 'identity', 'realm', 'spiritRoot'] as const;
    for (const field of scalarFields) {
      const value = profile[field];
      if (value === undefined) continue;
      if (field === 'spiritRoot' && rules.spiritRootRolls > 0) { skip('protagonist.spiritRoot', 'spiritRootRollRequired'); continue; }
      if (field === 'realm' && !realmAllowed(next.mode, value)) { skip('protagonist.realm', 'realmUnavailable'); continue; }
      next.protagonist[field] = value;
      applied.push(`protagonist.${field}`);
    }
    if (profile.fortunes !== undefined) {
      if (!rules.manualFortunes) { if (profile.fortunes.length) skip('protagonist.fortunes', 'manualFortunesUnavailable'); }
      else next.protagonist.fortunes = complete ? clone(profile.fortunes) : append('protagonist.fortunes', next.protagonist.fortunes, profile.fortunes);
    }
    if (profile.techniques !== undefined) next.protagonist.techniques = complete ? clone(profile.techniques) : append('protagonist.techniques', next.protagonist.techniques, profile.techniques);
  }
  if (values.companions !== undefined) {
    if (!rules.companions) { if (values.companions.length) skip('companions', 'addingCompanionsUnavailable'); }
    else next.companions = complete ? clone(values.companions) : append('companions', next.companions, values.companions);
  }
  if (preset.scope === 'partial' && preset.values.companion) {
    const index = options.companionIndex;
    if (!rules.companions) skip('companion', 'editingCompanionsUnavailable');
    else if (index === undefined || !Number.isSafeInteger(index) || index < 0 || !next.companions[index]) skip('companion', 'companionSelectionRequired');
    else {
      const existing = next.companions[index]!;
      const incoming = companionSchema.parse({ ...existing, ...preset.values.companion });
      const collision = next.companions.findIndex((companion, other) => other !== index && companion.name === incoming.name);
      if (collision >= 0) {
        const id = `companion.name:${incoming.name}`;
        conflicts.push({ id, field: 'companion.name', name: incoming.name, existing: next.companions[collision]!, incoming });
        if (options.resolutions?.[id] === 'replace') {
          next.companions[index] = incoming;
          next.companions.splice(collision, 1);
          applied.push('companion');
        }
      } else { next.companions[index] = incoming; applied.push('companion'); }
    }
  }
  if (values.opening !== undefined) { next.opening = clone(values.opening); applied.push('opening'); }
  return finish(current, next, applied, skipped, conflicts, options);
}

const atomicPresetIdentity = { entryId: 'entry_00000000-0000-7000-8000-000000000000', displayName: '选用内容', scope: 'partial' as const };
export type OpeningAtomicTarget = 'protagonist' | 'companion';
/** The profile fields a protagonist and a companion both have, so one can take the other's value. */
export const OPENING_SHARED_PROFILE_FIELDS: ReadonlySet<string> = new Set(
  Object.keys(protagonistFieldsSchema.shape).filter((key) => key in companionFieldsSchema.shape),
);

/** Takes an already-resolved value, never a URL or a directory index. */
export function applyOpeningAtom(current: OpeningDraft, field: AtomicField, value: unknown, options: OpeningApplyOptions & { target?: OpeningAtomicTarget } = {}): OpeningApplyResult {
  let patch: Partial<Record<keyof OpeningPartialValues, unknown>>;
  if (field === 'opening') patch = { opening: value };
  else if (field === 'companions') patch = { companions: [value] };
  else if (field === 'protagonist.fortunes') patch = { protagonist: { fortunes: [value] } };
  else if (field === 'protagonist.techniques') patch = { protagonist: { techniques: [value] } };
  else if (field === 'protagonist') {
    // Validate the whole profile before discarding the two separate item lists.
    const profile = protagonistFieldsSchema.parse(value);
    delete profile.fortunes;
    delete profile.techniques;
    patch = { protagonist: profile };
  } else if (field === 'companion') patch = { companion: value };
  else {
    const [source, key] = field.split('.');
    const target = options.target ?? (source === 'protagonist' ? 'protagonist' : 'companion');
    if (!key || (target !== (source === 'protagonist' ? 'protagonist' : 'companion') && !OPENING_SHARED_PROFILE_FIELDS.has(key))) throw new OpeningRuleError('fieldTargetMismatch');
    patch = { [target]: { [key]: value } };
  }
  const preset = openingPresetDataSchema.parse({ ...atomicPresetIdentity, values: patch });
  return applyParsedPreset(current, preset, options);
}

export function switchOpeningMode(current: OpeningDraft, mode: Mode): OpeningApplyResult {
  if (current.mode === mode) return finish(current, current, [], [], [], {});
  const next = clone(current);
  const skipped: OpeningIssue[] = [];
  next.mode = mode;
  next.random = createOpeningRandomState();
  const rules = OPENING_MODE_RULES[mode];
  if (rules.spiritRootRolls > 0) {
    if (next.protagonist.spiritRoot) skipped.push({ field: 'protagonist.spiritRoot', code: 'spiritRootRerollRequired' });
    next.protagonist.spiritRoot = '';
  }
  if (!rules.manualFortunes) {
    if (next.protagonist.fortunes.length) skipped.push({ field: 'protagonist.fortunes', code: 'manualFortunesUnavailable' });
    next.protagonist.fortunes = [];
  }
  if (!rules.companions) {
    if (next.companions.length) skipped.push({ field: 'companions', code: 'companionsUnavailable' });
    next.companions = [];
  }
  if (!realmAllowed(mode, next.protagonist.realm)) {
    skipped.push({ field: 'protagonist.realm', code: 'realmReset' });
    next.protagonist.realm = createOpeningDraft(mode).protagonist.realm;
  }
  return finish(current, next, ['mode'], skipped, [], {});
}

export function getOpeningEffectiveSpiritRoot(draft: OpeningDraft): string {
  return OPENING_MODE_RULES[draft.mode].spiritRootRolls === 0 ? draft.protagonist.spiritRoot : draft.random.spiritRootResult ?? '';
}
export function getOpeningEffectiveFortunes(draft: OpeningDraft): Fortune[] {
  return [...(OPENING_MODE_RULES[draft.mode].manualFortunes ? draft.protagonist.fortunes : []), ...draft.random.selected.map((item) => item.fortune)].map(clone);
}
/** Shared by start validation and draws; it does not require completed character fields. */
export function validateOpeningRandomRules({ mode, random }: Pick<OpeningDraft, 'mode' | 'random'>, coreVersion?: string): OpeningIssue[] {
  const issues: OpeningIssue[] = [];
  const add = (field: string, code: OpeningIssueCode) => issues.push({ field, code });
  const rules = openingModeRules(mode, coreVersion);
  if (random.spiritRootTenUsed && (mode !== 'normal' || !rules.batchRoots || random.spiritRootRolls < 10)) {
    add('random.spiritRootRolls', 'invalidSpiritRootRolls');
  }
  if (random.spiritRootRolls > rules.spiritRootRolls || (random.spiritRootResult !== null && random.spiritRootRolls === 0)) add('random.spiritRootRolls', 'invalidSpiritRootRolls');
  if (rules.fortuneRolls !== null && random.fortuneRolls > rules.fortuneRolls) add('random.fortuneRolls', 'fortuneRollLimitExceeded');
  if (!rules.cheat && random.cheat) add('random.cheat', 'cheatUnavailable');
  if (!rules.customSelection && random.customSelection) add('random.customSelection', 'customSelectionUnavailable');
  if (!rules.cheat && [...random.candidates, ...random.selected].some((item) => item.isTrue)) add('random', 'trueFortunesUnavailable');
  if (random.candidates.length > openingFortuneCandidateLimit({ mode, random }, coreVersion)) add('random.candidates', 'unverifiedFortuneCandidates');
  if (!openingUniqueNames(random.candidates.map((item) => item.fortune))) add('random.candidates', 'duplicateFortuneCandidates');
  if (random.candidates.length && random.fortuneRolls === 0) add('random.candidates', 'unverifiedFortuneCandidates');
  if (random.heavy && !random.ero) add('random.heavy', 'heavyRequiresEro');
  if (!random.customSelection) {
    if (random.selected.some((selected) => !random.candidates.some((candidate) => sameOpeningFortuneCandidate(candidate, selected)))) add('random.selected', 'selectionOutsideCandidates');
    const normal = random.selected.filter((item) => item.kind === 'normal').length;
    const ero = random.selected.filter((item) => item.kind === 'ero').length;
    if (normal > 1 || ero > (random.ero ? 1 : 0)) add('random.selected', 'tooManySelectedPerCategory');
  }
  return issues;
}

export function validateOpeningStart(draft: OpeningDraft, coreVersion?: string): OpeningIssue[] {
  const result = openingDraftSchema.safeParse(draft);
  if (!result.success) return result.error.issues.map((issue) => ({ field: issue.path.join('.'), code: openingSchemaIssueCode(issue) }));
  // The saved draft accepts any text here; starting needs text that can be stored and sent.
  const { name: _name, techniques: _techniques, fortunes: _fortunes, ...profile } = draft.protagonist;
  const text = protagonistFieldsSchema.safeParse(profile);
  return [
    ...(text.error?.issues ?? []).map((issue) => ({ field: `protagonist.${issue.path.join('.')}`, code: openingSchemaIssueCode(issue) })),
    ...validateParsedOpeningStart(draft, coreVersion),
  ];
}

/** The start rules beyond the draft schema, for a draft its caller has just parsed with `openingDraftSchema`. */
export function validateParsedOpeningStart(draft: OpeningDraft, coreVersion?: string): OpeningIssue[] {
  const issues: OpeningIssue[] = [];
  const add = (field: string, code: OpeningIssueCode) => issues.push({ field, code });
  const { mode, protagonist, random } = draft;
  if (!protagonist.name.trim()) add('protagonist.name', 'protagonistNameRequired');
  if (draft.opening.kind === 'fixed') for (const code of validateOpeningFirstText(draft.opening.text)) add('opening', code);
  if (!realmAllowed(mode, protagonist.realm)) add('protagonist.realm', 'realmUnavailable');
  const rules = OPENING_MODE_RULES[mode];
  if (rules.spiritRootRolls > 0) {
    if (!random.spiritRootResult?.trim() || !random.spiritRootRolls) add('protagonist.spiritRoot', 'spiritRootRollMissing');
    if (protagonist.spiritRoot) add('protagonist.spiritRoot', 'spiritRootRollRequired');
  }
  if (!rules.manualFortunes && protagonist.fortunes.length) add('protagonist.fortunes', 'manualFortunesUnavailable');
  if (!rules.companions && draft.companions.length) add('companions', 'companionsUnavailable');
  if (!openingUniqueNames(getOpeningEffectiveFortunes(draft))) add('protagonist.fortunes', 'duplicateEffectiveFortunes');
  return [...issues, ...validateOpeningRandomRules(draft, coreVersion)];
}

/**
 * The start rules for an opening that is already checkpointed. Shipped creators
 * gave 5.7.1 the rules from before 5.7.0, and the chat may hold that opening's
 * first writes, so a checkpoint either rule set admits still resumes.
 */
export function validateCheckpointedOpeningStart(draft: OpeningDraft, coreVersion: string): OpeningIssue[] {
  const issues = validateParsedOpeningStart(draft, coreVersion);
  return issues.length && coreVersion === '5.7.1' && !validateParsedOpeningStart(draft).length ? [] : issues;
}
