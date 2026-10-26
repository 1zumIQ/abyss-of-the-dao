import { z } from 'zod';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import type { OpeningIssue } from '@daoyuan/rules/opening';
import {
  sameOpeningFortuneCandidate,
  type OpeningDraft,
  type OpeningFortuneCandidate,
} from '@daoyuan/domain/opening/draft';
import type { OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import rawSnapshot from './builtin-data.json';
import rawCardIdentities from './card-identities.json';
import { openingBuiltinSnapshotSchema, openingCoreVersionSchema, type OpeningSourceData } from '@daoyuan/card-data/opening/contracts';

export { openingCoreVersionSchema } from '@daoyuan/card-data/opening/contracts';
export type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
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
type SourceFortune = OpeningSourceData['restrictedFortunePresets'][number];
export function toOpeningFortuneCandidate(fortune: SourceFortune, kind: 'normal' | 'ero', isTrue = false): OpeningFortuneCandidate {
  return { fortune: { name: fortune.name, description: fortune.desc }, kind, isTrue };
}
export function getOpeningEroFortunePool(data: OpeningSourceData): SourceFortune[] {
  return [...data.femaleEroPresets, ...data.maleEroPresets, ...data.neutralEroPresets, ...data.heavyEroPresets, ...data.heavyEroFemalePresets];
}

/** Check membership in the exact card-version pools; mode/state rules live in validateOpeningRandomRules. */
export function validateOpeningRandomState(coreVersion: string, draft: OpeningDraft): OpeningIssue[] {
  const data = getOpeningBuiltinData(coreVersion);
  const issues: OpeningIssue[] = [];
  const add = (field: string, code: OpeningIssueCode) => issues.push({ field, code });
  const { random: state } = draft;
  const all = [...data.restrictedFortunePresets.map((fortune) => toOpeningFortuneCandidate(fortune, 'normal')), ...data.trueFortunePresets.map((fortune) => toOpeningFortuneCandidate(fortune, 'normal', true)), ...getOpeningEroFortunePool(data).map((fortune) => toOpeningFortuneCandidate(fortune, 'ero'))];
  if ([...state.candidates, ...state.selected].some((item) => !all.some((entry) => sameOpeningFortuneCandidate(entry, item)))) {
    add('random', 'fortuneOutsideSourceCard');
  }
  const randomTruePool = data.trueFortunePresets.slice(0, data.restrictedFortunePresets.length);
  if ([...state.candidates, ...(state.customSelection ? [] : state.selected)].some((item) =>
    item.isTrue && !randomTruePool.some((fortune) => sameOpeningFortuneCandidate(toOpeningFortuneCandidate(fortune, 'normal', true), item)))) {
    add('random', 'trueFortuneOutsideRandomRange');
  }
  const spiritRootValues = data.spiritRootConfig.grades.flatMap((grade) => {
    const attributes = grade.name === '天品' ? data.spiritRootConfig.attributes
      : ['地品', '玄品'].includes(grade.name) ? data.spiritRootConfig.attributes.slice(0, 8) : data.spiritRootConfig.attributes.slice(0, 5);
    return attributes.map((attribute) => `${grade.name} · ${attribute} (${grade.desc})`);
  });
  if (state.spiritRootResult !== null && !spiritRootValues.includes(state.spiritRootResult)) add('random.spiritRootResult', 'spiritRootNotOriginal');
  return issues;
}

export { OPENING_POOL_NAMES, openingSourceDataSchema, type OpeningSourceData } from '@daoyuan/card-data/opening/contracts';
