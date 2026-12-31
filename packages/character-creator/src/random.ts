import {
  getOpeningBuiltinData,
  getOpeningEroFortunePool,
  openingFortuneCandidates,
  openingRootGrades,
  toOpeningFortuneCandidate,
  validateOpeningRandomState,
} from '@daoyuan/card-data/opening';
import type { OpeningSourceData, OpeningSourceFortune } from '@daoyuan/card-data/opening/contracts';
import { canRollOpeningRoots, openingFortuneCandidateLimit, openingFortuneRollsLeft, openingModeRules, validateOpeningRandomRules } from '@daoyuan/rules/opening';
import { sameOpeningFortuneCandidate, type OpeningDraft, type OpeningFortuneCandidate } from '@daoyuan/domain/opening/draft';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';

type OpeningRng = () => number;

function eroDrawPool(data: OpeningSourceData, gender: string, heavy: boolean): OpeningSourceFortune[] {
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
  if (!canRollOpeningRoots(next, coreVersion, count)) {
    throw new OpeningRuleError('spiritRootRollsExhausted');
  }
  const grades = openingRootGrades(coreVersion);
  const results = Array.from({ length: count }, () => {
    const roll = rng();
    let cumulative = 0;
    const rank = grades.findIndex((grade) => {
      cumulative += grade.probability;
      return roll < cumulative;
    });
    const { outcomes } = grades[Math.max(0, rank)]!;
    return { rank, text: outcomes[Math.floor(rng() * outcomes.length)]! };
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
  const { mixedFortunes } = openingModeRules(next.mode, coreVersion);
  const left = openingFortuneRollsLeft(next);
  const count = openingFortuneCandidateLimit(next, coreVersion);
  if (next.random.customSelection) throw new OpeningRuleError('customSelectionActive');
  if (left !== null && left <= 0) throw new OpeningRuleError('fortuneRollsExhausted');
  const data = getOpeningBuiltinData(coreVersion);
  const stateIssues = [...validateOpeningRandomRules(next, coreVersion), ...validateOpeningRandomState(coreVersion, next)];
  if (stateIssues.length) throw new OpeningRuleError(stateIssues[0]!.code);
  const generated: OpeningFortuneCandidate[] = [];
  const names = new Set<string>();
  const lockedNormal = next.random.selected.find((entry) => entry.kind === 'normal');
  const lockedEro = next.random.selected.find((entry) => entry.kind === 'ero');
  const draw = (pool: readonly OpeningSourceFortune[], count: number, kind: OpeningFortuneCandidate['kind'], locked?: OpeningFortuneCandidate) => {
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
      if (kind === 'normal' && next.random.cheat) {
        // Original algorithm substitutes the SAME normal-pool index with 5% probability.
        if (rng() < 0.05 && index < data.trueFortunePresets.length) {
          fortune = data.trueFortunePresets[index]!;
          isTrue = true;
        }
      }
      if (names.has(fortune.name)) continue;
      names.add(fortune.name);
      generated.push(toOpeningFortuneCandidate(fortune, kind, isTrue));
      added += 1;
    }
  };
  if (mixedFortunes) {
    for (const locked of [lockedNormal, next.random.ero && lockedEro]) {
      if (locked) { generated.push(locked); names.add(locked.fortune.name); }
    }
    const extra = eroDrawPool(data, next.protagonist.gender, next.random.heavy);
    const trueChance = next.random.cheat ? 0.05 : 0;
    const extraChance = next.random.ero ? 0.05 : 0;
    for (let attempt = 0; generated.length < count && attempt < 200; attempt++) {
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
    draw(data.restrictedFortunePresets, count / 2, 'normal', lockedNormal);
    draw(eroDrawPool(data, next.protagonist.gender, next.random.heavy), count / 2, 'ero', lockedEro);
  } else draw(data.restrictedFortunePresets, count, 'normal', lockedNormal);
  next.random.candidates = generated;
  next.random.selected = generated.filter((entry) => next.random.selected.some((selected) => selected.fortune.name === entry.fortune.name));
  next.random.fortuneRolls += 1;
  return next;
}

// A creator displays one pool at a time. Picks change the draft, but only
// these two switches change which of the card's original fortunes it offers.
let lastPool: (Pick<OpeningDraft['random'], 'cheat' | 'ero'> & {
  coreVersion: string;
  candidates: readonly OpeningFortuneCandidate[];
}) | undefined;

/** The original simple-mode panel includes every ero pool; heavy is not a strict filter. */
export function getOpeningSelectableFortunes(draft: OpeningDraft, coreVersion: string): readonly OpeningFortuneCandidate[] {
  if (draft.mode !== 'simple') return [];
  const { cheat, ero } = draft.random;
  if (lastPool?.coreVersion === coreVersion && lastPool.cheat === cheat && lastPool.ero === ero) {
    return lastPool.candidates;
  }
  const candidates = Object.freeze(openingFortuneCandidates(coreVersion).filter(
    (item) => (!item.isTrue || cheat) && (item.kind !== 'ero' || ero),
  ));
  lastPool = { coreVersion, cheat, ero, candidates };
  return candidates;
}

export function selectOpeningFortune(draft: OpeningDraft, input: OpeningFortuneCandidate, coreVersion: string): OpeningDraft {
  const pool = draft.random.customSelection ? getOpeningSelectableFortunes(draft, coreVersion) : draft.random.candidates;
  if (!pool.includes(input) && !pool.some((entry) => sameOpeningFortuneCandidate(entry, input))) throw new OpeningRuleError('fortuneUnavailable');
  const next = structuredClone(draft);
  const item = structuredClone(input);
  const { selected, customSelection, ero } = next.random;
  if (selected.some((entry) => sameOpeningFortuneCandidate(entry, item))) {
    next.random.selected = selected.filter((entry) => !sameOpeningFortuneCandidate(entry, item));
  } else {
    // Selected names stay unique, so another pool's fortune of the same name is replaced.
    next.random.selected = [...selected.filter((entry) => entry.fortune.name !== item.fortune.name
      && (customSelection || (ero && entry.kind !== item.kind))), item];
  }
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
