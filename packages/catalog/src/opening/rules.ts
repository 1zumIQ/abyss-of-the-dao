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
      if (field === 'spiritRoot' && next.mode !== 'simple') { skip('protagonist.spiritRoot', '当前模式的灵根须由本次抽取获得'); continue; }
      if (field === 'realm' && !realmAllowed(next.mode, value)) { skip('protagonist.realm', '境界不符合当前模式'); continue; }
      next.protagonist[field] = value;
      applied.push(`protagonist.${field}`);
    }
    if (profile.fortunes !== undefined) {
      if (next.mode !== 'simple') { if (profile.fortunes.length) skip('protagonist.fortunes', '当前模式不允许手动气运'); }
      else next.protagonist.fortunes = complete ? clone(profile.fortunes) : append('protagonist.fortunes', next.protagonist.fortunes, profile.fortunes);
    }
    if (profile.techniques !== undefined) next.protagonist.techniques = complete ? clone(profile.techniques) : append('protagonist.techniques', next.protagonist.techniques, profile.techniques);
  }
  if (values.companions !== undefined) {
    if (next.mode !== 'simple') { if (values.companions.length) skip('companions', '当前模式不允许添加道侣'); }
    else next.companions = complete ? clone(values.companions) : append('companions', next.companions, values.companions);
  }
  if (preset.scope === 'partial' && preset.values.companion) {
    const index = options.companionIndex;
    if (next.mode !== 'simple') skip('companion', '当前模式不允许编辑道侣');
    else if (index === undefined || !Number.isSafeInteger(index) || index < 0 || !next.companions[index]) skip('companion', '请先选择当前道侣');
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
    if (!key || (target !== (source === 'protagonist' ? 'protagonist' : 'companion') && !commonFields.has(key))) throw new Error('该字段不适用于选中的人物');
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
    if (next.protagonist.spiritRoot) skipped.push({ field: 'protagonist.spiritRoot', reason: '切换模式后须重新抽取灵根' });
    if (next.protagonist.fortunes.length) skipped.push({ field: 'protagonist.fortunes', reason: '当前模式不允许手动气运' });
    if (next.companions.length) skipped.push({ field: 'companions', reason: '当前模式不允许道侣' });
    next.protagonist.spiritRoot = '';
    next.protagonist.fortunes = [];
    next.companions = [];
  }
  if (!realmAllowed(mode, next.protagonist.realm)) {
    skipped.push({ field: 'protagonist.realm', reason: '境界已恢复为当前模式初始值' });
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
  if (random.spiritRootRolls > rules.spiritRootRolls || (random.spiritRootResult !== null && random.spiritRootRolls === 0)) add('random.spiritRootRolls', '灵根抽取状态无效');
  if (rules.fortuneRolls !== null && random.fortuneRolls > rules.fortuneRolls) add('random.fortuneRolls', '气运抽取次数超限');
  if (!rules.cheat && random.cheat) add('random.cheat', '困难模式不允许逆天改命');
  if (!rules.customSelection && random.customSelection) add('random.customSelection', '当前模式不允许自选气运');
  if (mode === 'hard' && [...random.candidates, ...random.selected].some((item) => item.isTrue)) add('random', '困难模式不能取得真气运');
  if (random.candidates.length > (random.ero ? 10 : mode === 'hard' ? 5 : 10)) add('random.candidates', '气运候选数量超限');
  if (!openingUniqueNames(random.candidates.map((item) => item.fortune))) add('random.candidates', '气运候选重复');
  if (random.candidates.length && random.fortuneRolls === 0) add('random.candidates', '候选缺少抽取状态');
  if (random.heavy && !random.ero) add('random.heavy', '重口选项须启用合欢');
  if (!random.customSelection) {
    if (random.selected.some((selected) => !random.candidates.some((candidate) => sameOpeningFortuneCandidate(candidate, selected)))) add('random.selected', '选中的气运必须来自当前抽取候选');
    const normal = random.selected.filter((item) => item.kind === 'normal').length;
    const ero = random.selected.filter((item) => item.kind === 'ero').length;
    if (normal > 1 || ero > (random.ero ? 1 : 0)) add('random.selected', '每类气运最多选择一项');
  }
  return issues;
}

export function validateOpeningStart(draft: OpeningDraft): OpeningIssue[] {
  const result = openingDraftSchema.safeParse(draft);
  if (!result.success) return result.error.issues.map((issue) => ({ field: issue.path.join('.'), reason: issue.message }));
  const issues: OpeningIssue[] = [];
  const add = (field: string, reason: string) => issues.push({ field, reason });
  const { mode, protagonist, random } = draft;
  if (!protagonist.name.trim()) add('protagonist.name', '请填写主角姓名');
  if (draft.opening.kind === 'fixed') for (const reason of validateOpeningFirstText(draft.opening.text)) add('opening', reason);
  if (!realmAllowed(mode, protagonist.realm)) add('protagonist.realm', '境界不符合当前模式');
  if (mode !== 'simple') {
    if (!random.spiritRootResult?.trim() || !random.spiritRootRolls) add('protagonist.spiritRoot', '请先抽取本次灵根');
    if (protagonist.spiritRoot) add('protagonist.spiritRoot', '当前模式不允许手动灵根');
    if (protagonist.fortunes.length) add('protagonist.fortunes', '当前模式不允许手动气运');
    if (draft.companions.length) add('companions', '当前模式不允许道侣');
  }
  if (!openingUniqueNames(getOpeningEffectiveFortunes(draft))) add('protagonist.fortunes', '选中的气运与手动气运名称重复');
  return [...issues, ...validateOpeningRandomRules(draft)];
}

/** Snapshots are deliberately in memory; callers do not record ordinary typing or draws. */
export function rememberOpeningUndo(history: readonly OpeningDraft[], previous: OpeningDraft): OpeningDraft[] {
  return [...history.slice(-19), clone(previous)];
}
export function undoOpeningChange(history: readonly OpeningDraft[]): { draft: OpeningDraft | null; history: OpeningDraft[] } {
  return { draft: history.length ? clone(history[history.length - 1]!) : null, history: history.slice(0, -1).map(clone) };
}
