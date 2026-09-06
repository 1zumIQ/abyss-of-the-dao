import {
  characterPath,
  decodeCharacterRouteName,
} from '@daoyuan/catalog/character/routes';
import {
  LORE_CATEGORIES,
  type LoreCategory,
} from '@daoyuan/catalog/lore/domain';
import {
  decodeLorePathSegment,
  loreEntryPath,
  parseLoreEntrySlug,
} from '@daoyuan/catalog/lore/routes';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning/policy';

export const AGENT_KNOWLEDGE_SEARCH_API_PATH = '/api/v1/catalog/agent/search' as const;
export const AGENT_KNOWLEDGE_SEARCH_PAGE_API_PATH = '/api/v2/catalog/agent/search' as const;

const publishedVersionKeys = new Set<string>(PUBLISHED_VERSION_KEYS);

export type AgentKnowledgeCanonicalTarget =
  | Readonly<{
      kind: 'character';
      version: PublishedVersionKey;
      title: string;
      canonicalPath: string;
    }>
  | Readonly<{
      kind: 'lore';
      version: PublishedVersionKey;
      category: LoreCategory;
      entryId: number;
      title: string;
      canonicalPath: string;
    }>;

function isCanonicalTitle(value: string): boolean {
  return value.length > 0
    && value === value.trim()
    && value === value.normalize('NFC');
}

function publishedVersion(value: string): PublishedVersionKey | null {
  return publishedVersionKeys.has(value)
    ? value as PublishedVersionKey
    : null;
}

export function parseAgentKnowledgeCanonicalPath(
  value: unknown,
): AgentKnowledgeCanonicalTarget | null {
  try {
    return parseCanonicalPath(value);
  } catch {
    return null;
  }
}

function parseCanonicalPath(
  value: unknown,
): AgentKnowledgeCanonicalTarget | null {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > 2_048
    || !value.startsWith('/')
    || value.includes('?')
    || value.includes('#')
  ) {
    return null;
  }

  const segments = value.split('/');
  const version = publishedVersion(segments[1] ?? '');
  if (!version) return null;

  if (segments.length === 4 && segments[2] === 'characters') {
    const rawName = segments[3];
    if (!rawName) return null;
    const title = decodeCharacterRouteName(rawName);
    if (
      !isCanonicalTitle(title)
      || characterPath(version, title) !== value
    ) {
      return null;
    }
    return Object.freeze({
      kind: 'character',
      version,
      title,
      canonicalPath: value,
    });
  }

  if (segments.length === 5 && segments[2] === 'lore') {
    const rawCategory = segments[3];
    const rawEntry = segments[4];
    if (!rawCategory || !rawEntry) return null;
    const category = decodeLorePathSegment(rawCategory);
    const parsedEntry = parseLoreEntrySlug(rawEntry);
    if (
      !LORE_CATEGORIES.includes(category as LoreCategory)
      || !parsedEntry
      || !isCanonicalTitle(parsedEntry.title)
    ) {
      return null;
    }
    const typedCategory = category as LoreCategory;
    if (loreEntryPath(version, {
      id: parsedEntry.id,
      category: typedCategory,
      title: parsedEntry.title,
    }) !== value) {
      return null;
    }
    return Object.freeze({
      kind: 'lore',
      version,
      category: typedCategory,
      entryId: parsedEntry.id,
      title: parsedEntry.title,
      canonicalPath: value,
    });
  }

  return null;
}

export function isAgentKnowledgeCanonicalPath(value: unknown): value is string {
  return parseAgentKnowledgeCanonicalPath(value) !== null;
}
