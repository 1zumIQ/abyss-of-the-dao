import type {
  ConcreteVersionKey,
  VersionKey,
} from '@/modules/catalog/versioning';
import type {
  LoreCategory,
  LoreRecord,
} from '@/modules/catalog/lore/domain';

export {
  LORE_SEARCH_QUERY_PARAM,
  readLoreSearchQuery,
  withLoreSearchQuery,
} from './search-query';

const LORE_SEGMENT_ESCAPE = '~';
const LORE_SEGMENT_ESCAPED_SLASH = '~2F';

export type LoreCategoryRouteParams = {
  version: VersionKey;
  category: LoreCategory;
};

export type LoreEntryRouteParams = LoreCategoryRouteParams & {
  entry: string;
};

export function loreIndexPath<Version extends ConcreteVersionKey>(version: Version): `/${Version}/lore` {
  return `/${version}/lore`;
}

export function loreCategoryRouteParam(category: LoreCategory): string {
  return encodeLoreSegmentValue(category);
}

export function loreCategoryPath<Version extends ConcreteVersionKey>(
  version: Version,
  category: LoreCategory,
): `/${Version}/lore/${string}` {
  return `/${version}/lore/${encodeURIComponent(loreCategoryRouteParam(category))}`;
}

export function loreEntrySlug(entry: Pick<LoreRecord, 'id' | 'title'>): string {
  return `${entry.id}-${encodeLoreSegmentValue(entry.title)}`;
}

export function loreEntryPath<Version extends ConcreteVersionKey>(
  version: Version,
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>,
): `/${Version}/lore/${string}/${string}` {
  return `/${version}/lore/${encodeURIComponent(loreCategoryRouteParam(entry.category))}/${encodeURIComponent(loreEntrySlug(entry))}`;
}

export function decodeLoreRouteSegment(value: string): string {
  return decodeLoreSegmentValue(normalizeLoreRouteSegmentInput(value));
}

export function decodeLorePathSegment(value: string): string {
  return decodeLoreSegmentValue(normalizeLoreRouteSegmentInput(value));
}

export function parseLoreEntrySlug(value: string): { id: number; title: string } | null {
  const normalized = normalizeLoreRouteSegmentInput(value);
  const separatorIndex = normalized.indexOf('-');
  if (separatorIndex <= 0 || separatorIndex === normalized.length - 1) return null;

  const id = Number.parseInt(normalized.slice(0, separatorIndex), 10);
  if (!Number.isSafeInteger(id) || id < 0) return null;

  return {
    id,
    title: decodeLoreSegmentValue(normalized.slice(separatorIndex + 1)),
  };
}

export function isCanonicalLoreCategory(rawCategory: string, category: LoreCategory): boolean {
  return normalizeLoreRouteSegmentInput(rawCategory) === loreCategoryRouteParam(category);
}

export function isCanonicalLoreEntrySlug(rawEntry: string, entry: Pick<LoreRecord, 'id' | 'title'>): boolean {
  return normalizeLoreRouteSegmentInput(rawEntry) === loreEntrySlug(entry);
}

export function matchesLoreEntrySlug(rawEntry: string, entry: Pick<LoreRecord, 'id' | 'title'>): boolean {
  const parsed = parseLoreEntrySlug(rawEntry);
  return parsed?.id === entry.id && parsed.title === entry.title;
}

function normalizeLoreRouteSegmentInput(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function encodeLoreSegmentValue(value: string): string {
  return value
    .replaceAll(LORE_SEGMENT_ESCAPE, `${LORE_SEGMENT_ESCAPE}${LORE_SEGMENT_ESCAPE}`)
    .replaceAll('/', LORE_SEGMENT_ESCAPED_SLASH);
}

function decodeLoreSegmentValue(value: string): string {
  let decoded = '';

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char !== LORE_SEGMENT_ESCAPE) {
      decoded += char;
      continue;
    }

    if (value[index + 1] === LORE_SEGMENT_ESCAPE) {
      decoded += LORE_SEGMENT_ESCAPE;
      index += 1;
      continue;
    }

    if (value.startsWith(LORE_SEGMENT_ESCAPED_SLASH, index)) {
      decoded += '/';
      index += LORE_SEGMENT_ESCAPED_SLASH.length - 1;
      continue;
    }

    decoded += char;
  }

  return decoded;
}
