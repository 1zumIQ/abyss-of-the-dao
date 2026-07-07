import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import type { LoreRecord } from '../domain/lore';
import { characterPath } from '../domain/characterRoute';
import { characterCardSummary } from '../domain/characterSummary';
import { loreEntryPath } from '../domain/loreRoute';
import { markdownPlainTextSummary } from '../domain/markdownSummary';

export type TermKind = 'character' | 'lore';

export type TermIndex = {
  schemaVersion: 2;
  sourceVersion: VersionKey;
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
  version: VersionKey;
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
    schemaVersion: 2,
    sourceVersion: input.version,
    generatedAt: input.generatedAt,
    canonicalOrigin,
    assetOrigin,
    appOrigin,
    records: [...characterRecords, ...loreRecords],
  };
}

function buildCharacterTermRecord(version: VersionKey, origin: string, character: CharacterRecord): TermRecord {
  const path = characterPath(version, character.name);
  const record: TermRecord = {
    id: `character:${character.name}`,
    kind: 'character',
    title: character.name,
    terms: uniqueTerms([character.name, ...character.aliases]),
    summary: characterCardSummary(character),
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

function buildLoreTermRecord(version: VersionKey, origin: string, entry: LoreRecord): TermRecord {
  const path = loreEntryPath(version, entry);

  return {
    id: `lore:${entry.category}:${entry.id}`,
    kind: 'lore',
    title: entry.title,
    terms: uniqueTerms([entry.title, ...entry.keys]),
    summary: `${entry.category} · ${markdownPlainTextSummary(firstMeaningfulLine(entry.rawText), 48)}`,
    href: absoluteUrl(origin, path),
    embedHref: absoluteUrl(origin, `/embed${path}`),
    category: entry.category,
    priority: 20,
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
