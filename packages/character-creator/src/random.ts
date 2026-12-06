import { getOpeningBuiltinData, getOpeningEroFortunePool, toOpeningFortuneCandidate, validateOpeningRandomState } from '@daoyuan/card-data/opening';
import type { OpeningSourceData } from '@daoyuan/card-data/opening/contracts';
import { OPENING_MODE_RULES, validateOpeningRandomRules } from '@daoyuan/rules/opening';
import { sameOpeningFortuneCandidate, type OpeningDraft, type OpeningFortuneCandidate } from '@daoyuan/domain/opening/draft';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';

type OpeningRng = () => number;
type SourceFortune = OpeningSourceData['restrictedFortunePresets'][number];

function eroDrawPool(data: OpeningSourceData, gender: string, heavy: boolean): SourceFortune[] {
  const female = /女|女性|雌|雌性/u.test(gender.trim());
  const male = !female && /男|男性|雄|雄性/u.test(gender.trim());
  let pool = female ? [...data.femaleEroPresets, ...data.neutralEroPresets]
    : male ? [...data.maleEroPresets, ...data.neutralEroPresets] : getOpeningEroFortunePool(data);
  // Preserve original unknown-gender branch, including repeated heavy-pool indices.
  if (heavy) pool = [...pool, ...(female ? data.heavyEroFemalePresets : male ? data.heavyEroPresets : [...data.heavyEroPresets, ...data.heavyEroFemalePresets])];
  return pool;
}

export function drawOpeningSpiritRoot(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  const next = structuredClone(draft);
  const limit = OPENING_MODE_RULES[next.mode].spiritRootRolls;
  if (next.random.spiritRootRolls >= limit) throw new OpeningRuleError('spiritRootRollsExhausted');
  const { spiritRootConfig } = getOpeningBuiltinData(coreVersion);
  const roll = rng();
  let cumulative = 0;
  let selected = spiritRootConfig.grades[0]!;
  for (const grade of spiritRootConfig.grades) {
    cumulative += grade.probability;
    if (roll < cumulative) { selected = grade; break; }
  }
  let attributes = spiritRootConfig.attributes.slice(0, 5);
  if (selected.name === '地品' || selected.name === '玄品') attributes = [...attributes, '风灵根', '雷灵根', '冰灵根'];
  else if (selected.name === '天品') attributes = [...spiritRootConfig.attributes];
  const attribute = attributes[Math.floor(rng() * attributes.length)]!;
  next.random.spiritRootResult = `${selected.name} · ${attribute} (${selected.desc})`;
  next.random.spiritRootRolls += 1;
  return next;
}

export function drawOpeningFortunes(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  const next = structuredClone(draft);
  const limit = OPENING_MODE_RULES[next.mode].fortuneRolls;
  if (next.random.customSelection) throw new OpeningRuleError('customSelectionActive');
  if (limit !== null && next.random.fortuneRolls >= limit) throw new OpeningRuleError('fortuneRollsExhausted');
  const data = getOpeningBuiltinData(coreVersion);
  const stateIssues = [...validateOpeningRandomRules(next), ...validateOpeningRandomState(coreVersion, next)];
  if (stateIssues.length) throw new OpeningRuleError(stateIssues[0]!.code);
  const generated: OpeningFortuneCandidate[] = [];
  const names = new Set<string>();
  const lockedNormal = next.random.selected.find((entry) => entry.kind === 'normal');
  const lockedEro = next.random.selected.find((entry) => entry.kind === 'ero');
  const draw = (pool: readonly SourceFortune[], count: number, kind: 'normal' | 'ero', locked?: OpeningFortuneCandidate) => {
    let remaining = count;
    // `locked` already belongs to `next`, this draw's own clone.
    if (locked) { generated.push(locked); names.add(locked.fortune.name); remaining -= 1; }
    const indices = Array.from({ length: pool.length }, (_, index) => index);
    let added = 0;
    while (added < remaining && indices.length) {
      const position = Math.floor(rng() * indices.length);
      const index = indices.splice(position, 1)[0]!;
      let fortune = pool[index]!;
      let isTrue = false;
      if (kind === 'normal' && next.random.cheat && next.mode !== 'hard') {
        // Original algorithm substitutes the SAME normal-pool index with 5% probability.
        if (rng() < 0.05 && index < data.trueFortunePresets.length) {
          fortune = data.trueFortunePresets[index]!;
          isTrue = true;
        } else if (index < data.restrictedFortunePresets.length) fortune = data.restrictedFortunePresets[index]!;
      } else if (kind === 'normal' && next.mode === 'hard' && index < data.restrictedFortunePresets.length) fortune = data.restrictedFortunePresets[index]!;
      if (names.has(fortune.name)) continue;
      names.add(fortune.name);
      generated.push(toOpeningFortuneCandidate(fortune, kind, isTrue));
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
    ...(draft.random.cheat ? data.trueFortunePresets.map((fortune) => toOpeningFortuneCandidate(fortune, 'normal', true)) : []),
    ...data.restrictedFortunePresets.map((fortune) => toOpeningFortuneCandidate(fortune, 'normal')),
    ...(draft.random.ero ? getOpeningEroFortunePool(data).map((fortune) => toOpeningFortuneCandidate(fortune, 'ero')) : []),
  ];
}

export function selectOpeningFortune(draft: OpeningDraft, input: OpeningFortuneCandidate, coreVersion: string): OpeningDraft {
  const next = structuredClone(draft);
  const item = structuredClone(input);
  const pool = next.random.customSelection ? getOpeningSelectableFortunes(next, coreVersion) : next.random.candidates;
  if (!pool.some((entry) => sameOpeningFortuneCandidate(entry, item))) throw new OpeningRuleError('fortuneUnavailable');
  const alreadySelected = next.random.selected.some((entry) => entry.fortune.name === item.fortune.name);
  if (alreadySelected) next.random.selected = next.random.selected.filter((entry) => entry.fortune.name !== item.fortune.name);
  else if (next.random.customSelection) next.random.selected.push(item);
  else next.random.selected = [...next.random.selected.filter((entry) => next.random.ero && entry.kind !== item.kind), item];
  return next;
}

export function setOpeningRandomOptions(draft: OpeningDraft, options: Partial<Pick<OpeningDraft['random'], 'cheat' | 'ero' | 'heavy' | 'customSelection'>>): OpeningDraft {
  const next = structuredClone(draft);
  Object.assign(next.random, options);
  const rules = OPENING_MODE_RULES[next.mode];
  if (!rules.cheat && next.random.cheat) throw new OpeningRuleError('cheatUnavailable');
  if (!rules.customSelection && next.random.customSelection) throw new OpeningRuleError('customSelectionUnavailable');
  if (!next.random.ero) {
    next.random.heavy = false;
    next.random.candidates = next.random.candidates.filter((entry) => entry.kind === 'normal');
    next.random.selected = next.random.selected.filter((entry) => entry.kind === 'normal');
  }
  if (!next.random.customSelection) next.random.selected = next.random.selected.filter((entry) => next.random.candidates.some((candidate) => sameOpeningFortuneCandidate(candidate, entry))).filter((entry, index, values) => values.findIndex((candidate) => candidate.kind === entry.kind) === index);
  return next;
}
