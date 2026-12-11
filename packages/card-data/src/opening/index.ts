import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { z } from 'zod';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import type { OpeningIssue } from '@daoyuan/rules/opening';
import {
  type OpeningDraft,
  type OpeningFortuneCandidate,
} from '@daoyuan/domain/opening/draft';
import type { OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import rawSnapshot from './builtin-data.json';
import rawCardIdentities from './card-identities.json';
import { openingSourceDataSchema, openingCoreVersionSchema, type OpeningSourceData } from '@daoyuan/card-data/opening/contracts';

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
type SourceFortune = OpeningSourceData['restrictedFortunePresets'][number];
export function toOpeningFortuneCandidate(fortune: SourceFortune, kind: 'normal' | 'ero', isTrue = false): OpeningFortuneCandidate {
  return { fortune: { name: fortune.name, description: fortune.desc }, kind, isTrue };
}
export function getOpeningEroFortunePool(data: OpeningSourceData): SourceFortune[] {
  return [...data.femaleEroPresets, ...data.maleEroPresets, ...data.neutralEroPresets, ...data.heavyEroPresets, ...data.heavyEroFemalePresets];
}

function fortuneKey({ kind, isTrue, fortune }: OpeningFortuneCandidate): string {
  return JSON.stringify([kind, isTrue, fortune.name, fortune.description]);
}

function indexOpeningData(version: OpeningCoreVersion) {
  const data = deepFreeze(openingSourceDataSchema.parse(rawSnapshot[version]));
  const keys = (pool: SourceFortune[], kind: 'normal' | 'ero', isTrue = false) =>
    pool.map((fortune) => fortuneKey(toOpeningFortuneCandidate(fortune, kind, isTrue)));
  const trueKeys = keys(data.trueFortunePresets, 'normal', true);
  const fortunes = new Set([...keys(data.restrictedFortunePresets, 'normal'), ...trueKeys, ...keys(getOpeningEroFortunePool(data), 'ero')]);
  const randomTrue = new Set(trueKeys.slice(0, data.restrictedFortunePresets.length));
  const spiritRootValues = new Set(data.spiritRootConfig.grades.flatMap((grade) => {
    const attributes = grade.name === '天品' ? data.spiritRootConfig.attributes
      : ['地品', '玄品'].includes(grade.name) ? data.spiritRootConfig.attributes.slice(0, 8) : data.spiritRootConfig.attributes.slice(0, 5);
    return attributes.map((attribute) => `${grade.name} · ${attribute} (${grade.desc})`);
  }));
  return { data, fortunes, randomTrue, spiritRootValues };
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
  if (candidates.some((item) => !fortunes.has(fortuneKey(item)))) {
    add('random', 'fortuneOutsideSourceCard');
  }
  if ((state.customSelection ? state.candidates : candidates).some((item) => item.isTrue && !randomTrue.has(fortuneKey(item)))) {
    add('random', 'trueFortuneOutsideRandomRange');
  }
  if (state.spiritRootResult !== null && !spiritRootValues.has(state.spiritRootResult)) add('random.spiritRootResult', 'spiritRootNotOriginal');
  return issues;
}
