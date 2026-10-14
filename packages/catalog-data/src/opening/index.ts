import { z } from 'zod';
import type { OpeningCoreVersion } from '@daoyuan/catalog/versioning/cards';
import {
  OPENING_MODE_RULES, openingDraftSchema, openingFortuneCandidateSchema, sameOpeningFortuneCandidate, validateOpeningRandomRules,
  type OpeningDraft, type OpeningFortuneCandidate, type OpeningIssue,
} from '@daoyuan/catalog/opening/rules';
import rawSnapshot from './builtin-data.json';
import rawCardIdentities from './card-identities.json';
import { openingBuiltinSnapshotSchema, openingCoreVersionSchema, type OpeningSourceData } from '@daoyuan/catalog-data/opening/contracts';

export { openingCoreVersionSchema } from '@daoyuan/catalog-data/opening/contracts';
export type { OpeningCoreVersion } from '@daoyuan/catalog/versioning/cards';
export type OpeningRng = () => number;
const snapshot = openingBuiltinSnapshotSchema.parse(rawSnapshot);
const cardIdentities = z.array(z.object({
  coreVersion: openingCoreVersionSchema,
  formalName: z.string().min(1), aliases: z.array(z.string().min(1)),
}).strict()).parse(rawCardIdentities);

/** Soft version identity from reviewed names; component classification is not an opening identity. */
export function getOpeningCardIdentity(name: unknown): { coreVersion: OpeningCoreVersion } | null {
  if (typeof name !== 'string') return null;
  const identity = cardIdentities.find((entry) => entry.formalName === name || entry.aliases.includes(name));
  return identity ? { coreVersion: identity.coreVersion } : null;
}

/** Extracted source data only. No Workshop candidate can enter these pools. */
export function getOpeningBuiltinData(coreVersion: string): OpeningSourceData {
  const version = openingCoreVersionSchema.parse(coreVersion);
  return structuredClone(snapshot[version]);
}
function random(rng: OpeningRng): number {
  const value = rng();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Random values must be in the range [0, 1)');
  return value;
}
type SourceFortune = OpeningSourceData['restrictedFortunePresets'][number];
function candidate(fortune: SourceFortune, kind: 'normal' | 'ero', isTrue = false): OpeningFortuneCandidate {
  return { fortune: { name: fortune.name, description: fortune.desc }, kind, isTrue };
}
function allEro(data: OpeningSourceData): SourceFortune[] {
  return [...data.femaleEroPresets, ...data.maleEroPresets, ...data.neutralEroPresets, ...data.heavyEroPresets, ...data.heavyEroFemalePresets];
}
function eroDrawPool(data: OpeningSourceData, gender: string, heavy: boolean): SourceFortune[] {
  const female = /女|女性|雌|雌性/u.test(gender.trim());
  const male = !female && /男|男性|雄|雄性/u.test(gender.trim());
  let pool = female ? [...data.femaleEroPresets, ...data.neutralEroPresets]
    : male ? [...data.maleEroPresets, ...data.neutralEroPresets] : allEro(data);
  // Preserve original unknown-gender branch, including repeated heavy-pool indices.
  if (heavy) pool = [...pool, ...(female ? data.heavyEroFemalePresets : male ? data.heavyEroPresets : [...data.heavyEroPresets, ...data.heavyEroFemalePresets])];
  return pool;
}

export function drawOpeningSpiritRoot(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  const next = openingDraftSchema.parse(draft);
  const limit = OPENING_MODE_RULES[next.mode].spiritRootRolls;
  if (next.random.spiritRootRolls >= limit) throw new Error('No spirit-root draws remain in the current mode');
  const { spiritRootConfig } = getOpeningBuiltinData(coreVersion);
  const roll = random(rng);
  let cumulative = 0;
  let selected = spiritRootConfig.grades[0]!;
  for (const grade of spiritRootConfig.grades) {
    cumulative += grade.probability;
    if (roll < cumulative) { selected = grade; break; }
  }
  let attributes = spiritRootConfig.attributes.slice(0, 5);
  if (selected.name === '地品' || selected.name === '玄品') attributes = [...attributes, '风灵根', '雷灵根', '冰灵根'];
  else if (selected.name === '天品') attributes = [...spiritRootConfig.attributes];
  const attribute = attributes[Math.floor(random(rng) * attributes.length)]!;
  next.random.spiritRootResult = `${selected.name} · ${attribute} (${selected.desc})`;
  next.random.spiritRootRolls += 1;
  return next;
}

export function drawOpeningFortunes(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  const next = openingDraftSchema.parse(draft);
  const limit = OPENING_MODE_RULES[next.mode].fortuneRolls;
  if (next.random.customSelection) throw new Error('Exit custom fortune selection before drawing');
  if (limit !== null && next.random.fortuneRolls >= limit) throw new Error('No fortune draws remain');
  const data = getOpeningBuiltinData(coreVersion);
  const stateIssues = [...validateOpeningRandomRules(next), ...validateOpeningRandomState(coreVersion, next)];
  if (stateIssues.length) throw new Error(stateIssues[0]!.reason);
  const generated: OpeningFortuneCandidate[] = [];
  const names = new Set<string>();
  const lockedNormal = next.random.selected.find((entry) => entry.kind === 'normal');
  const lockedEro = next.random.selected.find((entry) => entry.kind === 'ero');
  const draw = (pool: readonly SourceFortune[], count: number, kind: 'normal' | 'ero', locked?: OpeningFortuneCandidate) => {
    let remaining = count;
    if (locked) { generated.push(structuredClone(locked)); names.add(locked.fortune.name); remaining -= 1; }
    const indices = Array.from({ length: pool.length }, (_, index) => index);
    let added = 0;
    while (added < remaining && indices.length) {
      const position = Math.floor(random(rng) * indices.length);
      const index = indices.splice(position, 1)[0]!;
      let fortune = pool[index]!;
      let isTrue = false;
      if (kind === 'normal' && next.random.cheat && next.mode !== 'hard') {
        // Original algorithm substitutes the SAME normal-pool index with 5% probability.
        if (random(rng) < 0.05 && index < data.trueFortunePresets.length) {
          fortune = data.trueFortunePresets[index]!;
          isTrue = true;
        } else if (index < data.restrictedFortunePresets.length) fortune = data.restrictedFortunePresets[index]!;
      } else if (kind === 'normal' && next.mode === 'hard' && index < data.restrictedFortunePresets.length) fortune = data.restrictedFortunePresets[index]!;
      if (names.has(fortune.name)) continue;
      names.add(fortune.name);
      generated.push(candidate(fortune, kind, isTrue));
      added += 1;
    }
  };
  if (next.random.ero) {
    draw(data.restrictedFortunePresets, 5, 'normal', lockedNormal);
    draw(eroDrawPool(data, next.protagonist.gender, next.random.heavy), 5, 'ero', lockedEro);
  } else draw(data.restrictedFortunePresets, next.mode === 'hard' ? 5 : 10, 'normal', lockedNormal);
  next.random.candidates = generated;
  next.random.selected = generated.filter((entry) => next.random.selected.some((selected) => selected.fortune.name === entry.fortune.name));
  next.random.fortuneRolls += 1;
  return next;
}

/** The original simple-mode panel includes every ero pool; heavy is not a strict filter. */
export function getOpeningSelectableFortunes(draft: OpeningDraft, coreVersion: string): OpeningFortuneCandidate[] {
  if (draft.mode !== 'simple') return [];
  const data = getOpeningBuiltinData(coreVersion);
  return [
    ...(draft.random.cheat ? data.trueFortunePresets.map((fortune) => candidate(fortune, 'normal', true)) : []),
    ...data.restrictedFortunePresets.map((fortune) => candidate(fortune, 'normal')),
    ...(draft.random.ero ? allEro(data).map((fortune) => candidate(fortune, 'ero')) : []),
  ];
}

export function selectOpeningFortune(draft: OpeningDraft, input: OpeningFortuneCandidate, coreVersion: string): OpeningDraft {
  const next = openingDraftSchema.parse(draft);
  const item = openingFortuneCandidateSchema.parse(input);
  const pool = next.random.customSelection ? getOpeningSelectableFortunes(next, coreVersion) : next.random.candidates;
  if (!pool.some((entry) => sameOpeningFortuneCandidate(entry, item))) throw new Error('This fortune is not currently selectable');
  const alreadySelected = next.random.selected.some((entry) => entry.fortune.name === item.fortune.name);
  if (alreadySelected) next.random.selected = next.random.selected.filter((entry) => entry.fortune.name !== item.fortune.name);
  else if (next.random.customSelection) next.random.selected.push(item);
  else next.random.selected = [...next.random.selected.filter((entry) => next.random.ero && entry.kind !== item.kind), item];
  return next;
}

export function setOpeningRandomOptions(draft: OpeningDraft, options: Partial<Pick<OpeningDraft['random'], 'cheat' | 'ero' | 'heavy' | 'customSelection'>>): OpeningDraft {
  const next = openingDraftSchema.parse(draft);
  Object.assign(next.random, options);
  const rules = OPENING_MODE_RULES[next.mode];
  if (!rules.cheat && next.random.cheat) throw new Error('Hard mode does not allow fortune overrides');
  if (!rules.customSelection && next.random.customSelection) throw new Error('The current mode does not allow custom fortune selection');
  if (!next.random.ero) {
    next.random.heavy = false;
    next.random.candidates = next.random.candidates.filter((entry) => entry.kind === 'normal');
    next.random.selected = next.random.selected.filter((entry) => entry.kind === 'normal');
  }
  if (!next.random.customSelection) next.random.selected = next.random.selected.filter((entry) => next.random.candidates.some((candidate) => sameOpeningFortuneCandidate(candidate, entry))).filter((entry, index, values) => values.findIndex((candidate) => candidate.kind === entry.kind) === index);
  return openingDraftSchema.parse(next);
}

/** Check membership in the exact card-version pools; mode/state rules live in validateOpeningRandomRules. */
export function validateOpeningRandomState(coreVersion: string, draft: OpeningDraft): OpeningIssue[] {
  const data = getOpeningBuiltinData(coreVersion);
  const issues: OpeningIssue[] = [];
  const add = (field: string, reason: string) => issues.push({ field, reason });
  const { random: state } = draft;
  const all = [...data.restrictedFortunePresets.map((fortune) => candidate(fortune, 'normal')), ...data.trueFortunePresets.map((fortune) => candidate(fortune, 'normal', true)), ...allEro(data).map((fortune) => candidate(fortune, 'ero'))];
  if ([...state.candidates, ...state.selected].some((item) => !all.some((entry) => sameOpeningFortuneCandidate(entry, item)))) {
    add('random', 'The draw state contains a fortune outside the current source card');
  }
  const randomTruePool = data.trueFortunePresets.slice(0, data.restrictedFortunePresets.length);
  if ([...state.candidates, ...(state.customSelection ? [] : state.selected)].some((item) =>
    item.isTrue && !randomTruePool.some((fortune) => sameOpeningFortuneCandidate(candidate(fortune, 'normal', true), item)))) {
    add('random', 'This true fortune is outside the original random-draw index range');
  }
  const spiritRootValues = data.spiritRootConfig.grades.flatMap((grade) => {
    const attributes = grade.name === '天品' ? data.spiritRootConfig.attributes
      : ['地品', '玄品'].includes(grade.name) ? data.spiritRootConfig.attributes.slice(0, 8) : data.spiritRootConfig.attributes.slice(0, 5);
    return attributes.map((attribute) => `${grade.name} · ${attribute} (${grade.desc})`);
  });
  if (state.spiritRootResult !== null && !spiritRootValues.includes(state.spiritRootResult)) add('random.spiritRootResult', 'The spirit root is not an original draw result');
  return issues;
}

export { OPENING_POOL_NAMES, openingSourceDataSchema, type OpeningSourceData } from '@daoyuan/catalog-data/opening/contracts';
