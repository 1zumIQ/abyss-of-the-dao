import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { z } from 'zod';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import { openingModeRules, type OpeningIssue } from '@daoyuan/rules/opening';
import {
  openingFortuneKey,
  type OpeningDraft,
  type OpeningFortuneCandidate,
} from '@daoyuan/domain/opening/draft';
import type { OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import rawSnapshot from './builtin-data.json' with { type: 'json' };
import rawCardIdentities from './card-identities.json' with { type: 'json' };
import {
  openingCompanionCategory,
  openingSourceDataSchema,
  openingCoreVersionSchema,
  type OpeningSourceData,
  type OpeningSourceFortune,
} from '@daoyuan/card-data/opening/contracts';

export { OPENING_CREATOR_GREETING } from '@daoyuan/card-data/opening/contracts';

const snapshots = new Map<OpeningCoreVersion, ReturnType<typeof indexOpeningData>>();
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
  return structuredClone(openingSnapshot(coreVersion).data);
}
export function toOpeningFortuneCandidate(fortune: OpeningSourceFortune, kind: OpeningFortuneCandidate['kind'], isTrue = false): OpeningFortuneCandidate {
  return { fortune: { name: fortune.name, description: fortune.desc }, kind, isTrue };
}
export function getOpeningEroFortunePool(data: OpeningSourceData): OpeningSourceFortune[] {
  return [...data.femaleEroPresets, ...data.maleEroPresets, ...data.neutralEroPresets, ...data.heavyEroPresets, ...data.heavyEroFemalePresets];
}

type Roots = OpeningSourceData['spiritRootConfig'];
type Grade = Roots['grades'][number];

function rootOutcomes(config: Roots, grade: Grade) {
  if (grade.type) {
    const category = openingCompanionCategory(grade.type);
    const description = grade.type === 'jiuqi' ? '瑶池同源天道灵根' : '天道灵根';
    const bonuses = config[category.sourcePool]!;
    return config[category.roots]!.map(attribute => (
      `${grade.name} · ${attribute} (${description}，附带一次性伴生气运【${bonuses[attribute]!.name}】)`
    ));
  }
  const attributes = grade.name === '天品' ? config.attributes
    : config.attributes.slice(0, ['地品', '玄品'].includes(grade.name) ? 8 : 5);
  return attributes.map(attribute => `${grade.name} · ${attribute} (${grade.desc})`);
}

/** Custom roots follow the card's priority when a description names both kinds. */
export function openingRootBonus(coreVersion: string, text: string) {
  const config = openingSnapshot(coreVersion).data.spiritRootConfig;
  for (const kind of ['jiuqi', 'tiandao'] as const) {
    const category = openingCompanionCategory(kind);
    const name = config[category.roots]?.find(attribute => text.includes(attribute));
    if (name) return config[category.sourcePool]?.[name];
  }
}

/** Keep source order and probabilities for the draw, and exactly those outcomes for recovery. */
export function openingRootGrades(coreVersion: string) {
  return openingSnapshot(coreVersion).grades;
}

function indexOpeningData(version: OpeningCoreVersion) {
  const data = deepFreeze(openingSourceDataSchema.parse(rawSnapshot[version]));
  const keys = (pool: OpeningSourceFortune[], kind: OpeningFortuneCandidate['kind'], isTrue = false) =>
    pool.map((fortune) => openingFortuneKey(toOpeningFortuneCandidate(fortune, kind, isTrue)));
  const trueKeys = keys(data.trueFortunePresets, 'normal', true);
  const fortunes = new Set([...keys(data.restrictedFortunePresets, 'normal'), ...trueKeys, ...keys(getOpeningEroFortunePool(data), 'ero')]);
  const randomTrue = new Set(trueKeys.slice(0, data.restrictedFortunePresets.length));
  const grades = deepFreeze(data.spiritRootConfig.grades.map(grade => ({
    probability: grade.probability,
    outcomes: rootOutcomes(data.spiritRootConfig, grade),
  })));
  const spiritRootValues = new Set(grades.flatMap(grade => grade.outcomes));
  return { data, fortunes, randomTrue, grades, spiritRootValues };
}

function openingSnapshot(coreVersion: string) {
  const version = openingCoreVersionSchema.parse(coreVersion);
  let snapshot = snapshots.get(version);
  if (snapshot === undefined) {
    snapshot = indexOpeningData(version);
    snapshots.set(version, snapshot);
  }
  return snapshot;
}

/** Check membership in the exact card-version pools; mode/state rules live in validateOpeningRandomRules. */
export function validateOpeningRandomState(coreVersion: string, draft: OpeningDraft): OpeningIssue[] {
  const { fortunes, randomTrue, spiritRootValues } = openingSnapshot(coreVersion);
  const issues: OpeningIssue[] = [];
  const add = (field: string, code: OpeningIssueCode) => issues.push({ field, code });
  const { random: state } = draft;
  const candidates = [...state.candidates, ...state.selected];
  if (candidates.some((item) => !fortunes.has(openingFortuneKey(item)))) {
    add('random', 'fortuneOutsideSourceCard');
  }
  const rolled = state.customSelection ? state.candidates : candidates;
  if (!openingModeRules(draft.mode, coreVersion).mixedFortunes
    && rolled.some((item) => item.isTrue && !randomTrue.has(openingFortuneKey(item)))) {
    add('random', 'trueFortuneOutsideRandomRange');
  }
  if (state.spiritRootResult !== null && !spiritRootValues.has(state.spiritRootResult)) add('random.spiritRootResult', 'spiritRootNotOriginal');
  return issues;
}
