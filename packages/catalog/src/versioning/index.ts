export {
  CATALOG_VERSION_REGISTRY,
  CONCRETE_VERSION_KEYS,
  REGISTERED_VERSION_KEYS,
  VERSION_LABELS,
  getCatalogVersionCapabilities,
  getCatalogVersionRegistration,
  isRegisteredVersionKey,
  normalizeRegisteredVersionKey,
  type CatalogVersionCapabilities,
  type CatalogVersionRegistration,
  type ConcreteVersionKey,
  type RegisteredVersionKey,
} from './registry';
export {
  CATALOG_VERSION_POLICY,
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
  VERSION_KEYS,
  VERSION_SELECTOR_ORDER,
  type CatalogVersionPolicy,
  type PublishedVersionKey,
  type PublishedVersionKey as VersionKey,
} from './policy';
export {
  isConcreteVersionKey,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
  versionPath,
} from './normalization';
