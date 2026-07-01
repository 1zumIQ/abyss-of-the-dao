import type { VersionKey } from '../config/versions';
import type { LoreCategory, LoreRecord } from './lore';

export type LoreCategoryRouteParams = {
  version: VersionKey;
  category: LoreCategory;
};

export type LoreEntryRouteParams = LoreCategoryRouteParams & {
  entry: string;
};

export function loreIndexPath(version: VersionKey): `/${VersionKey}/lore` {
  return `/${version}/lore`;
}

export function loreCategoryPath(version: VersionKey, category: LoreCategory): `/${VersionKey}/lore/${string}` {
  return `/${version}/lore/${encodeURIComponent(category)}`;
}

export function loreEntrySlug(entry: Pick<LoreRecord, 'id' | 'title'>): string {
  return `${entry.id}-${entry.title}`;
}

export function loreEntryPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/${VersionKey}/lore/${string}/${string}` {
  return `/${version}/lore/${encodeURIComponent(entry.category)}/${encodeURIComponent(loreEntrySlug(entry))}`;
}

export function decodeLoreRouteSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseLoreEntrySlug(value: string): { id: number; title: string } | null {
  const decoded = decodeLoreRouteSegment(value);
  const separatorIndex = decoded.indexOf('-');
  if (separatorIndex <= 0 || separatorIndex === decoded.length - 1) return null;

  const id = Number.parseInt(decoded.slice(0, separatorIndex), 10);
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  return {
    id,
    title: decoded.slice(separatorIndex + 1),
  };
}

export function isCanonicalLoreCategory(rawCategory: string, category: LoreCategory): boolean {
  return decodeLoreRouteSegment(rawCategory) === category;
}

export function isCanonicalLoreEntrySlug(rawEntry: string, entry: Pick<LoreRecord, 'id' | 'title'>): boolean {
  return decodeLoreRouteSegment(rawEntry) === loreEntrySlug(entry);
}
