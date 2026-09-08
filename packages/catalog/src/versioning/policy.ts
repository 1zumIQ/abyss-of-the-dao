import {
  CATALOG_VERSION_REGISTRY,
  getCatalogVersionRegistration,
  type RegisteredVersionKey,
} from './registry';

export type CatalogVersionPolicy = {
  published: readonly RegisteredVersionKey[];
  default: RegisteredVersionKey;
  termIndexLatest: RegisteredVersionKey;
};

export const CATALOG_VERSION_POLICY = {
  published: ['v49', 'v50', 'v51', 'v52', 'v53', 'v54'],
  default: 'v54',
  termIndexLatest: 'v54',
} as const satisfies CatalogVersionPolicy;

export type PublishedVersionKey = (typeof CATALOG_VERSION_POLICY.published)[number];
export type VersionKey = PublishedVersionKey;
type CatalogVersionRegistration = (typeof CATALOG_VERSION_REGISTRY)[number];
export type PublishedCoreVersion = Extract<
  CatalogVersionRegistration,
  { key: PublishedVersionKey }
>['coreVersion'];

export const PUBLISHED_VERSION_KEYS = CATALOG_VERSION_POLICY.published;
export const PUBLISHED_CORE_VERSIONS = Object.freeze(
  PUBLISHED_VERSION_KEYS.map(
    (version) => getCatalogVersionRegistration(version).coreVersion as PublishedCoreVersion,
  ),
) as readonly PublishedCoreVersion[];
/** Compatibility name for public Catalog consumers. Prefer PUBLISHED_VERSION_KEYS. */
export const VERSION_KEYS = PUBLISHED_VERSION_KEYS;

const PUBLISHED_VERSION_KEY_BY_CORE_VERSION = new Map<PublishedCoreVersion, PublishedVersionKey>(
  PUBLISHED_VERSION_KEYS.map((version) => [
    getCatalogVersionRegistration(version).coreVersion as PublishedCoreVersion,
    version,
  ]),
);

/** Resolves only explicitly published core versions and never applies a default. */
export function getPublishedVersionKeyByCoreVersion(
  coreVersion: unknown,
): PublishedVersionKey | undefined {
  return typeof coreVersion === 'string'
    ? PUBLISHED_VERSION_KEY_BY_CORE_VERSION.get(coreVersion as PublishedCoreVersion)
    : undefined;
}

export function deriveVersionSelectorOrder<const Key extends string>(
  published: readonly Key[],
): readonly Key[] {
  return Object.freeze([...published].reverse());
}

export const VERSION_SELECTOR_ORDER = deriveVersionSelectorOrder(PUBLISHED_VERSION_KEYS);
export const DEFAULT_VERSION_KEY: PublishedVersionKey = CATALOG_VERSION_POLICY.default;
export const TERM_INDEX_LATEST_VERSION_KEY: PublishedVersionKey = CATALOG_VERSION_POLICY.termIndexLatest;
