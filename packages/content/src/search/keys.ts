import {
  builtinWikiEntryNumber,
  wikiEntryIdSchema,
  wikiEntryKindSchema,
  type WikiEntryId,
  type WikiEntryKind,
} from '@daoyuan/content/wiki-dataset/identity';
import { BUILTIN_WIKI_ENTRY_ID_PREFIX } from '@daoyuan/content/workshop-identity';

// Pages name scopes and keys long before a search loads, so nothing here may
// import the artifact codecs of `@daoyuan/content/search`.

export const CATALOG_SEARCH_SCOPES = ['characters', 'lore', 'fortunes'] as const;
export type CatalogSearchScope = typeof CATALOG_SEARCH_SCOPES[number];

/** The Wiki entry kind each scope holds; Fortunes are not Wiki entries. */
export const CATALOG_SEARCH_SCOPE_ENTRY_KIND = Object.freeze({
  characters: 'character',
  lore: 'lore',
  fortunes: null,
} as const satisfies Record<CatalogSearchScope, WikiEntryKind | null>);

/** The scopes whose documents are Wiki entries: everything a Workshop Dataset can hold. */
export type WikiEntrySearchScope = {
  [Scope in CatalogSearchScope]: typeof CATALOG_SEARCH_SCOPE_ENTRY_KIND[Scope] extends null ? never : Scope
}[CatalogSearchScope];
export const WIKI_ENTRY_SEARCH_SCOPES = CATALOG_SEARCH_SCOPES.filter(
  (scope): scope is WikiEntrySearchScope => CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope] !== null,
) as unknown as readonly [WikiEntrySearchScope, ...WikiEntrySearchScope[]];

const ENTRY_SEARCH_KEY_PREFIX = { character: 'character:', lore: 'lore:' } as const satisfies Record<WikiEntryKind, string>;
const FORTUNE_SEARCH_KEY_PREFIX = 'fortune:';

export function expectedCatalogSearchKeyPrefix(scope: CatalogSearchScope): string {
  const kind = CATALOG_SEARCH_SCOPE_ENTRY_KIND[scope];
  return kind === null ? FORTUNE_SEARCH_KEY_PREFIX : ENTRY_SEARCH_KEY_PREFIX[kind];
}

/**
 * The search document key of a Wiki entry inside its own Dataset's artifacts.
 * A builtin entry keeps the key its published artifacts already use,
 * `<kind>:<record number>`; a Workshop entry's key carries its whole entry ID.
 * A key is local to one Dataset: a hit is identified by the Dataset its
 * artifact belongs to together with the entry this key names.
 */
export function wikiEntrySearchKey(kind: WikiEntryKind, id: WikiEntryId): string {
  return `${ENTRY_SEARCH_KEY_PREFIX[kind]}${builtinWikiEntryNumber(id) ?? id}`;
}

/** The search document key of a fortune, numbered in its own version's list. */
export function fortuneSearchKey(id: number): string {
  return `${FORTUNE_SEARCH_KEY_PREFIX}${id}`;
}

/** The entry a character or Lore search key names; null for any other key. */
export function wikiEntryOfSearchKey(key: string): Readonly<{ kind: WikiEntryKind; id: WikiEntryId }> | null {
  for (const kind of wikiEntryKindSchema.options) {
    const prefix = ENTRY_SEARCH_KEY_PREFIX[kind];
    if (!key.startsWith(prefix)) continue;
    const local = key.slice(prefix.length);
    const id = wikiEntryIdSchema.safeParse(/^[0-9]+$/u.test(local) ? `${BUILTIN_WIKI_ENTRY_ID_PREFIX}${local}` : local);
    return id.success && wikiEntrySearchKey(kind, id.data) === key ? { kind, id: id.data } : null;
  }
  return null;
}

/** The source of the Workshop's search artifacts, beside the builtin versions. */
export const WORKSHOP_SEARCH_SOURCE = 'workshop' as const;
