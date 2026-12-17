import { openingRootPool, openingRootText, getOpeningBuiltinData, getOpeningEroFortunePool, toOpeningFortuneCandidate, validateOpeningRandomState } from '@daoyuan/card-data/opening';
import type { OpeningSourceData } from '@daoyuan/card-data/opening/contracts';
import { OPENING_MODE_RULES, openingModeRules, validateOpeningRandomRules } from '@daoyuan/rules/opening';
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

export function drawOpeningRoots(draft: OpeningDraft, coreVersion: string, count: 1 | 10 | 100, rng: OpeningRng = Math.random) {
  const next = structuredClone(draft);
  const simple = next.mode === 'simple';
  const limit = openingModeRules(next.mode, coreVersion).spiritRootRolls;
  if ((simple && coreVersion !== '5.7.0') || (!simple && next.random.spiritRootRolls + count > limit)
    || (count > 1 && (coreVersion !== '5.7.0' || (!simple && (count !== 10 || next.random.spiritRootTenUsed))))) {
    throw new OpeningRuleError('spiritRootRollsExhausted');
  }
  const { spiritRootConfig: config } = getOpeningBuiltinData(coreVersion);
  const results = Array.from({ length: count }, () => {
    const roll = rng();
    let cumulative = 0;
    const rank = config.grades.findIndex((grade) => {
      cumulative += grade.probability;
      return roll < cumulative;
    });
    const grade = config.grades[Math.max(0, rank)]!;
    const pool = openingRootPool(config, grade);
    const attribute = pool[Math.floor(rng() * pool.length)]!;
    return { rank, text: openingRootText(config, grade, attribute) };
  }).sort((a, b) => b.rank - a.rank).map((item) => item.text);
  if (simple) next.protagonist.spiritRoot = results[0]!;
  else {
    next.random.spiritRootResult = results[0]!;
    next.random.spiritRootRolls += count;
    if (count === 10) next.random.spiritRootTenUsed = true;
  }
  return { next, results };
}

export function drawOpeningSpiritRoot(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  return drawOpeningRoots(draft, coreVersion, 1, rng).next;
}

export function drawOpeningFortunes(draft: OpeningDraft, coreVersion: string, rng: OpeningRng = Math.random): OpeningDraft {
  const next = structuredClone(draft);
  const limit = OPENING_MODE_RULES[next.mode].fortuneRolls;
  if (next.random.customSelection) throw new OpeningRuleError('customSelectionActive');
  if (limit !== null && next.random.fortuneRolls >= limit) throw new OpeningRuleError('fortuneRollsExhausted');
  const data = getOpeningBuiltinData(coreVersion);
  const stateIssues = [...validateOpeningRandomRules(next, coreVersion), ...validateOpeningRandomState(coreVersion, next)];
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
  if (coreVersion === '5.7.0' && next.mode === 'hard') {
    for (const locked of [lockedNormal, next.random.ero && lockedEro]) {
      if (locked) { generated.push(locked); names.add(locked.fortune.name); }
    }
    const extra = eroDrawPool(data, next.protagonist.gender, next.random.heavy);
    const trueChance = next.random.cheat ? 0.05 : 0;
    const extraChance = next.random.ero ? 0.05 : 0;
    for (let attempt = 0; generated.length < 5 && attempt < 200; attempt++) {
      const roll = rng();
      const isTrue = roll < trueChance;
      const isExtra = !isTrue && roll < trueChance + extraChance;
      const pool = isTrue ? data.trueFortunePresets : isExtra ? extra : data.restrictedFortunePresets;
      const fortune = pool[Math.floor(rng() * pool.length)]!;
      if (names.has(fortune.name)) continue;
      generated.push(toOpeningFortuneCandidate(fortune, isExtra ? 'ero' : 'normal', isTrue));
      names.add(fortune.name);
    }
  } else if (next.random.ero) {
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

export function setOpeningRandomOptions(draft: OpeningDraft, options: Partial<Pick<OpeningDraft['random'], 'cheat' | 'ero' | 'heavy' | 'customSelection'>>, coreVersion?: string): OpeningDraft {
  const next = structuredClone(draft);
  Object.assign(next.random, options);
  const rules = openingModeRules(next.mode, coreVersion);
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
