import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { characterCardSummary } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { characterTerms, defaultTermPriority, loreTerms } from '@daoyuan/content/terms/domain';
import { characterTermRecordId, loreTermRecordId } from '@daoyuan/content/wiki-dataset/identity';
import { WIKI_EMBED_PATH_PREFIX } from '@daoyuan/content/wiki-dataset/routes';
import { markdownPlainTextSummary } from './markdown-summary';
import type { TermIndex, TermRecord } from './term-index-codec';

export type BuildTermIndexInput = {
  version: ConcreteVersionKey;
  generatedAt: string;
  canonicalOrigin: string;
  assetOrigin: string;
  appOrigin: string;
  characters: readonly CharacterRecord[];
  loreEntries: readonly LoreRecord[];
};

export function buildTermIndex(input: BuildTermIndexInput): TermIndex {
  const canonicalOrigin = normalizeOrigin(input.canonicalOrigin);
  const assetOrigin = normalizeOrigin(input.assetOrigin);
  const appOrigin = normalizeOrigin(input.appOrigin);
  const characterRecords = input.characters
    .filter((character) => character.enabled)
    .map((character) => buildCharacterTermRecord(input.version, appOrigin, character));
  const loreRecords = input.loreEntries
    .filter((entry) => entry.enabled)
    .map((entry) => buildLoreTermRecord(input.version, appOrigin, entry));

  return {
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
): TermRecord {
  const path = characterPath(version, character.name);
  return {
    id: characterTermRecordId(character.name),
    kind: 'character',
    title: character.name,
    terms: uniqueTerms(characterTerms(character)),
    summary: characterCardSummary(character),
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `${WIKI_EMBED_PATH_PREFIX}${path}`),
    priority: defaultTermPriority('character'),
  };
}

function buildLoreTermRecord(
  version: ConcreteVersionKey,
  origin: string,
  entry: LoreRecord,
): TermRecord {
  const path = loreEntryPath(version, entry);
  const fallbackSummary = `${entry.category} · ${markdownPlainTextSummary(firstMeaningfulLine(entry.rawText), 48)}`;

  return {
    id: loreTermRecordId(entry),
    kind: 'lore',
    title: entry.title,
    terms: uniqueTerms(loreTerms(entry)),
    summary: fallbackSummary,
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `${WIKI_EMBED_PATH_PREFIX}${path}`),
    category: entry.category,
    priority: defaultTermPriority('lore'),
  };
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
