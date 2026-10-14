import { z } from 'zod';
import {
  companionFieldsSchema, companionSchema, fortuneSchema, modeSchema, openingNameSchema,
  openingPartialValuesSchema, openingPresetDataSchema, openingSchema, openingUniqueNames,
  protagonistFieldsSchema, techniqueSchema,
  type Companion, type Fortune, type Mode, type OpeningPartialValues,
  type OpeningPresetData, type Technique,
  validateOpeningFirstText,
} from './contracts';
import type { AtomicField } from './directory';

export { validateOpeningFirstText } from './contracts';

export const OPENING_NORMAL_REALMS = ['未修炼', '练气一层', '筑基初期'] as const;
export const OPENING_MODE_RULES = Object.freeze({
  simple: { spiritRootRolls: 0, fortuneRolls: null, manualFortunes: true, companions: true, cheat: true, customSelection: true },
  normal: { spiritRootRolls: 10, fortuneRolls: 10, manualFortunes: false, companions: false, cheat: true, customSelection: false },
  hard: { spiritRootRolls: 3, fortuneRolls: 5, manualFortunes: false, companions: false, cheat: false, customSelection: false },
});
export const openingFortuneCandidateSchema = z.object({
  fortune: fortuneSchema, kind: z.enum(['normal', 'ero']), isTrue: z.boolean(),
}).strict();
export type OpeningFortuneCandidate = z.infer<typeof openingFortuneCandidateSchema>;
export function sameOpeningFortuneCandidate(left: OpeningFortuneCandidate, right: OpeningFortuneCandidate): boolean {
  return left.kind === right.kind && left.isTrue === right.isTrue
    && left.fortune.name === right.fortune.name && left.fortune.description === right.fortune.description;
}
export const openingRandomStateSchema = z.object({
  spiritRootRolls: z.number().int().nonnegative().max(10),
  fortuneRolls: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  spiritRootResult: z.string().max(8192).nullable(),
  candidates: z.array(openingFortuneCandidateSchema),
  selected: z.array(openingFortuneCandidateSchema),
  cheat: z.boolean(), ero: z.boolean(), heavy: z.boolean(), customSelection: z.boolean(),
}).strict();
export type OpeningRandomState = z.infer<typeof openingRandomStateSchema>;
const draftProtagonistSchema = protagonistFieldsSchema.extend({
  name: z.union([z.literal(''), openingNameSchema]),
  gender: z.string().max(512), race: z.string().max(512), appearance: z.string().max(8192),
  identity: z.string().max(8192), realm: z.string().max(512), spiritRoot: z.string().max(8192),
  techniques: z.array(techniqueSchema).refine(openingUniqueNames),
  fortunes: z.array(fortuneSchema).refine(openingUniqueNames),
});
export const openingDraftSchema = z.object({
  mode: modeSchema,
  protagonist: draftProtagonistSchema,
  companions: z.array(companionSchema).refine(openingUniqueNames),
  opening: openingSchema,
  random: openingRandomStateSchema,
}).strict();
export type OpeningDraft = z.infer<typeof openingDraftSchema>;
export type OpeningIssue = { field: string; reason: string };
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

export function createOpeningRandomState(): OpeningRandomState {
  return { spiritRootRolls: 0, fortuneRolls: 0, spiritRootResult: null, candidates: [], selected: [], cheat: false, ero: false, heavy: false, customSelection: false };
}
export function createOpeningDraft(mode: Mode = 'simple'): OpeningDraft {
  return {
    mode: modeSchema.parse(mode),
    protagonist: { name: '', gender: '', race: '人族', appearance: '', identity: '', realm: mode === 'simple' ? '凡人（DC:0）' : '未修炼', spiritRoot: '', fortunes: [], techniques: [] },
    companions: [], opening: { kind: 'generated', scene: '' }, random: createOpeningRandomState(),
  };
}
function clone<T>(value: T): T { return structuredClone(value); }
function realmAllowed(mode: Mode, realm: string): boolean {
  return mode === 'simple' || (mode === 'hard' ? realm === '未修炼' : OPENING_NORMAL_REALMS.some((allowed) => allowed === realm));
}

function finish(current: OpeningDraft, next: OpeningDraft, applied: string[], skipped: OpeningIssue[], conflicts: OpeningConflict[], options: OpeningApplyOptions): OpeningApplyResult {
  const unresolved = conflicts.some((conflict) => !options.resolutions?.[conflict.id]);
  const changed = !unresolved && JSON.stringify(current) !== JSON.stringify(next);
  return { draft: changed ? next : current, changed, previous: changed ? clone(current) : null, applied: changed ? applied : [], skipped, conflicts };
}

/** Build an atomic proposal. Pending conflicts never change the returned current draft. */
export function applyOpeningPreset(current: OpeningDraft, input: OpeningPresetData, options: OpeningApplyOptions = {}): OpeningApplyResult {
  openingDraftSchema.parse(current);
  const preset = openingPresetDataSchema.parse(input);
  const complete = preset.scope === 'complete';
  const next = complete ? createOpeningDraft(preset.values.mode) : clone(current);
  const values = preset.values;
  const applied: string[] = complete ? ['complete'] : [];
  const skipped: OpeningIssue[] = [];
  const conflicts: OpeningConflict[] = [];
  const skip = (field: string, reason: string) => skipped.push({ field, reason });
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
      if (field === 'spiritRoot' && next.mode !== 'simple') { skip('protagonist.spiritRoot', 'Spirit roots must be rolled for the current mode'); continue; }
      if (field === 'realm' && !realmAllowed(next.mode, value)) { skip('protagonist.realm', 'Realm is not allowed in the current mode'); continue; }
      next.protagonist[field] = value;
      applied.push(`protagonist.${field}`);
    }
    if (profile.fortunes !== undefined) {
      if (next.mode !== 'simple') { if (profile.fortunes.length) skip('protagonist.fortunes', 'Manual fortunes are not allowed in the current mode'); }
      else next.protagonist.fortunes = complete ? clone(profile.fortunes) : append('protagonist.fortunes', next.protagonist.fortunes, profile.fortunes);
    }
    if (profile.techniques !== undefined) next.protagonist.techniques = complete ? clone(profile.techniques) : append('protagonist.techniques', next.protagonist.techniques, profile.techniques);
  }
  if (values.companions !== undefined) {
    if (next.mode !== 'simple') { if (values.companions.length) skip('companions', 'Adding companions is not allowed in the current mode'); }
    else next.companions = complete ? clone(values.companions) : append('companions', next.companions, values.companions);
  }
  if (preset.scope === 'partial' && preset.values.companion) {
    const index = options.companionIndex;
    if (next.mode !== 'simple') skip('companion', 'Editing companions is not allowed in the current mode');
    else if (index === undefined || !Number.isSafeInteger(index) || index < 0 || !next.companions[index]) skip('companion', 'Select the current companion first');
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
const commonFields = new Set(['name', 'gender', 'race', 'appearance', 'realm']);

/** Takes an already-resolved value, never a URL or a directory index. */
export function applyOpeningAtom(current: OpeningDraft, field: AtomicField, value: unknown, options: OpeningApplyOptions & { target?: OpeningAtomicTarget } = {}): OpeningApplyResult {
  let patch: OpeningPartialValues;
  if (field === 'opening') patch = { opening: openingSchema.parse(value) };
  else if (field === 'companions') patch = { companions: [companionSchema.parse(value)] };
  else if (field === 'protagonist.fortunes') patch = { protagonist: { fortunes: [fortuneSchema.parse(value)] } };
  else if (field === 'protagonist.techniques') patch = { protagonist: { techniques: [techniqueSchema.parse(value)] } };
  else if (field === 'protagonist') {
    const profile = protagonistFieldsSchema.parse(value);
    delete profile.fortunes;
    delete profile.techniques;
    patch = { protagonist: profile };
  } else if (field === 'companion') patch = { companion: companionFieldsSchema.parse(value) };
  else {
    const [source, key] = field.split('.');
    const target = options.target ?? (source === 'protagonist' ? 'protagonist' : 'companion');
    if (!key || (target !== (source === 'protagonist' ? 'protagonist' : 'companion') && !commonFields.has(key))) throw new Error('This field does not apply to the selected character');
    patch = target === 'protagonist'
      ? { protagonist: protagonistFieldsSchema.parse({ [key]: value }) }
      : { companion: companionFieldsSchema.parse({ [key]: value }) };
  }
  return applyOpeningPreset(current, { ...atomicPresetIdentity, values: openingPartialValuesSchema.parse(patch) }, options);
}

export function switchOpeningMode(current: OpeningDraft, mode: Mode): OpeningApplyResult {
  openingDraftSchema.parse(current);
  modeSchema.parse(mode);
  if (current.mode === mode) return finish(current, current, [], [], [], {});
  const next = clone(current);
  const skipped: OpeningIssue[] = [];
  next.mode = mode;
  next.random = createOpeningRandomState();
  if (mode !== 'simple') {
    if (next.protagonist.spiritRoot) skipped.push({ field: 'protagonist.spiritRoot', reason: 'Roll spirit roots again after changing mode' });
    if (next.protagonist.fortunes.length) skipped.push({ field: 'protagonist.fortunes', reason: 'Manual fortunes are not allowed in the current mode' });
    if (next.companions.length) skipped.push({ field: 'companions', reason: 'Companions are not allowed in the current mode' });
    next.protagonist.spiritRoot = '';
    next.protagonist.fortunes = [];
    next.companions = [];
  }
  if (!realmAllowed(mode, next.protagonist.realm)) {
    skipped.push({ field: 'protagonist.realm', reason: 'Realm was restored to the initial value for the current mode' });
    next.protagonist.realm = createOpeningDraft(mode).protagonist.realm;
  }
  return finish(current, next, ['mode'], skipped, [], {});
}

export function getOpeningEffectiveSpiritRoot(draft: OpeningDraft): string {
  return draft.mode === 'simple' ? draft.protagonist.spiritRoot : draft.random.spiritRootResult ?? '';
}
export function getOpeningEffectiveFortunes(draft: OpeningDraft): Fortune[] {
  return [...(draft.mode === 'simple' ? draft.protagonist.fortunes : []), ...draft.random.selected.map((item) => item.fortune)].map(clone);
}
/** Shared by start validation and draws; it does not require completed character fields. */
export function validateOpeningRandomRules({ mode, random }: Pick<OpeningDraft, 'mode' | 'random'>): OpeningIssue[] {
  const issues: OpeningIssue[] = [];
  const add = (field: string, reason: string) => issues.push({ field, reason });
  const rules = OPENING_MODE_RULES[mode];
  if (random.spiritRootRolls > rules.spiritRootRolls || (random.spiritRootResult !== null && random.spiritRootRolls === 0)) add('random.spiritRootRolls', 'Invalid spirit-root roll state');
  if (rules.fortuneRolls !== null && random.fortuneRolls > rules.fortuneRolls) add('random.fortuneRolls', 'Fortune rolls exceed the limit');
  if (!rules.cheat && random.cheat) add('random.cheat', 'Fate changes are not allowed in hard mode');
  if (!rules.customSelection && random.customSelection) add('random.customSelection', 'Custom fortune selection is not allowed in the current mode');
  if (mode === 'hard' && [...random.candidates, ...random.selected].some((item) => item.isTrue)) add('random', 'True fortunes are not allowed in hard mode');
  if (random.candidates.length > (random.ero ? 10 : mode === 'hard' ? 5 : 10)) add('random.candidates', 'Too many fortune candidates');
  if (!openingUniqueNames(random.candidates.map((item) => item.fortune))) add('random.candidates', 'Duplicate fortune candidates');
  if (random.candidates.length && random.fortuneRolls === 0) add('random.candidates', 'Candidates have no roll state');
  if (random.heavy && !random.ero) add('random.heavy', 'Explicit content requires erotic mode');
  if (!random.customSelection) {
    if (random.selected.some((selected) => !random.candidates.some((candidate) => sameOpeningFortuneCandidate(candidate, selected)))) add('random.selected', 'Selected fortunes must belong to the current roll candidates');
    const normal = random.selected.filter((item) => item.kind === 'normal').length;
    const ero = random.selected.filter((item) => item.kind === 'ero').length;
    if (normal > 1 || ero > (random.ero ? 1 : 0)) add('random.selected', 'Select at most one fortune from each category');
  }
  return issues;
}

export function validateOpeningStart(draft: OpeningDraft): OpeningIssue[] {
  const result = openingDraftSchema.safeParse(draft);
  if (!result.success) return result.error.issues.map((issue) => ({ field: issue.path.join('.'), reason: issue.message }));
  const issues: OpeningIssue[] = [];
  const add = (field: string, reason: string) => issues.push({ field, reason });
  const { mode, protagonist, random } = draft;
  if (!protagonist.name.trim()) add('protagonist.name', 'Enter the protagonist name');
  if (draft.opening.kind === 'fixed') for (const reason of validateOpeningFirstText(draft.opening.text)) add('opening', reason);
  if (!realmAllowed(mode, protagonist.realm)) add('protagonist.realm', 'Realm is not allowed in the current mode');
  if (mode !== 'simple') {
    if (!random.spiritRootResult?.trim() || !random.spiritRootRolls) add('protagonist.spiritRoot', 'Roll spirit roots for this attempt first');
    if (protagonist.spiritRoot) add('protagonist.spiritRoot', 'Manual spirit roots are not allowed in the current mode');
    if (protagonist.fortunes.length) add('protagonist.fortunes', 'Manual fortunes are not allowed in the current mode');
    if (draft.companions.length) add('companions', 'Companions are not allowed in the current mode');
  }
  if (!openingUniqueNames(getOpeningEffectiveFortunes(draft))) add('protagonist.fortunes', 'Selected and manual fortunes must have unique names');
  return [...issues, ...validateOpeningRandomRules(draft)];
}

/** Snapshots are deliberately in memory; callers do not record ordinary typing or draws. */
export function rememberOpeningUndo(history: readonly OpeningDraft[], previous: OpeningDraft): OpeningDraft[] {
  return [...history.slice(-19), clone(previous)];
}
export function undoOpeningChange(history: readonly OpeningDraft[]): { draft: OpeningDraft | null; history: OpeningDraft[] } {
  return { draft: history.length ? clone(history[history.length - 1]!) : null, history: history.slice(0, -1).map(clone) };
}
