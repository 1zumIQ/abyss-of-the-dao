import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import { characterCardSummary, type CharacterRecord } from '@daoyuan/catalog/character/domain';
import { characterPath } from '@daoyuan/catalog/character/routes';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { markdownPlainTextSummary } from './markdown-summary';

export type TermKind = 'character' | 'lore';

export type TermIndex = {
  schemaVersion: 2;
  sourceVersion: ConcreteVersionKey;
  generatedAt: string;
  canonicalOrigin: string;
  assetOrigin: string;
  appOrigin: string;
  records: TermRecord[];
};

export type TermRecord = {
  id: string;
  kind: TermKind;
  title: string;
  terms: string[];
  summary: string;
  href: string;
  embedHref: string;
  imageThumb?: string;
  imageThumbSize?: { width: number; height: number };
  category?: string;
  priority?: number;
};

export type BuildTermIndexInput = {
  version: ConcreteVersionKey;
  generatedAt: string;
  canonicalOrigin: string;
  assetOrigin: string;
  appOrigin: string;
  characters: readonly CharacterRecord[];
  loreEntries: readonly LoreRecord[];
  summariesById?: TermSummaryOverrides;
};

export type TermSummaryOverrides = Readonly<Record<string, string>> | ReadonlyMap<string, string>;

export function buildTermIndex(input: BuildTermIndexInput): TermIndex {
  const canonicalOrigin = normalizeOrigin(input.canonicalOrigin);
  const assetOrigin = normalizeOrigin(input.assetOrigin);
  const appOrigin = normalizeOrigin(input.appOrigin);
  const characterRecords = input.characters
    .filter((character) => character.enabled)
    .map((character) => buildCharacterTermRecord(input.version, appOrigin, character, input.summariesById));
  const loreRecords = input.loreEntries
    .filter((entry) => entry.enabled)
    .map((entry) => buildLoreTermRecord(input.version, appOrigin, entry, input.summariesById));

  return {
    schemaVersion: 2,
    sourceVersion: input.version,
    generatedAt: input.generatedAt,
    canonicalOrigin,
    assetOrigin,
    appOrigin,
    records: [...characterRecords, ...loreRecords],
  };
}

function buildCharacterTermRecord(
  version: ConcreteVersionKey,
  origin: string,
  character: CharacterRecord,
  summariesById: TermSummaryOverrides | undefined,
): TermRecord {
  const path = characterPath(version, character.name);
  const id = `character:${character.name}`;
  const record: TermRecord = {
    id,
    kind: 'character',
    title: character.name,
    terms: uniqueTerms([character.name, ...character.aliases]),
    summary: summaryForRecord(id, characterCardSummary(character), summariesById),
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `/embed${path}`),
    priority: 10,
  };

  if (character.imageThumb?.trim()) {
    record.imageThumb = character.imageThumb.trim();
  }
  if (character.imageThumbSize) {
    record.imageThumbSize = character.imageThumbSize;
  }

  return record;
}

function buildLoreTermRecord(
  version: ConcreteVersionKey,
  origin: string,
  entry: LoreRecord,
  summariesById: TermSummaryOverrides | undefined,
): TermRecord {
  const path = loreEntryPath(version, entry);
  const id = `lore:${entry.category}:${entry.id}`;
  const fallbackSummary = `${entry.category} · ${markdownPlainTextSummary(firstMeaningfulLine(entry.rawText), 48)}`;

  return {
    id,
    kind: 'lore',
    title: entry.title,
    terms: uniqueTerms([entry.title, ...entry.keys]),
    summary: summaryForRecord(id, fallbackSummary, summariesById),
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `/embed${path}`),
    category: entry.category,
    priority: 20,
  };
}

function summaryForRecord(
  id: string,
  fallbackSummary: string,
  summariesById: TermSummaryOverrides | undefined,
): string {
  if (!summariesById) {
    return fallbackSummary;
  }
  if (isSummaryMap(summariesById)) {
    return summariesById.get(id) ?? fallbackSummary;
  }
  return summariesById[id] ?? fallbackSummary;
}

function isSummaryMap(summariesById: TermSummaryOverrides): summariesById is ReadonlyMap<string, string> {
  return typeof (summariesById as ReadonlyMap<string, string>).get === 'function';
}

function uniqueTerms(terms: readonly string[]): string[] {
  return Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
}

function firstMeaningfulLine(text: string): string {
  return text.split(/\r?\n/).find((line) => line.trim()) ?? '';
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function absoluteUrl(origin: string, path: string): string {
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}
