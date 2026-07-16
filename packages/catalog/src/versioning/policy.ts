import type { RegisteredVersionKey } from './registry';

export type CatalogVersionPolicy = {
  published: readonly RegisteredVersionKey[];
  default: RegisteredVersionKey;
  termIndexLatest: RegisteredVersionKey;
};

export const CATALOG_VERSION_POLICY = {
  published: ['v49', 'v50', 'v51', 'v52'],
  default: 'v52',
  termIndexLatest: 'v52',
} as const satisfies CatalogVersionPolicy;

export type PublishedVersionKey = (typeof CATALOG_VERSION_POLICY.published)[number];

export const PUBLISHED_VERSION_KEYS = CATALOG_VERSION_POLICY.published;
/** Compatibility name for public Catalog consumers. Prefer PUBLISHED_VERSION_KEYS. */
export const VERSION_KEYS = PUBLISHED_VERSION_KEYS;

export function deriveVersionSelectorOrder<const Key extends string>(
  published: readonly Key[],
): readonly Key[] {
  return Object.freeze([...published].reverse());
}

export const VERSION_SELECTOR_ORDER = deriveVersionSelectorOrder(PUBLISHED_VERSION_KEYS);
export const DEFAULT_VERSION_KEY: PublishedVersionKey = CATALOG_VERSION_POLICY.default;
export const TERM_INDEX_LATEST_VERSION_KEY: PublishedVersionKey = CATALOG_VERSION_POLICY.termIndexLatest;
