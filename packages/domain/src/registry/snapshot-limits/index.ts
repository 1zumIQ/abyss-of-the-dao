export const REGISTRY_INDEX_MAX_PACKAGES = 10_000;
export const REGISTRY_INDEX_MAX_RELEASES = 10_000;
export const REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE = 256;
export const REGISTRY_INDEX_MAX_RELATION_EDGES = 100_000;
export const REGISTRY_INDEX_MAX_CARD_MANIFESTS = 64;
export const RELEASE_DOCUMENT_MAX_CANONICAL_BYTES = 12 * 1_024 * 1_024;
/** One ReleaseDocument's entry count. A single document is not the installation. */
export const RELEASE_DOCUMENT_MAX_ENTRIES = 4_096;
