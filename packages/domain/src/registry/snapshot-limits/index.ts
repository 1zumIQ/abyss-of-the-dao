/**
 * The Index holds what fits its canonical byte budget
 * (`REGISTRY_INDEX_MAX_CANONICAL_BYTES`), which readers check before parsing.
 * Packages, releases and CardManifests have no count of their own. Relations
 * keep the number one previewer solve admits (`maxRelations` in its profile).
 */
export const REGISTRY_INDEX_MAX_RELATION_EDGES = 100_000;
/**
 * A ReleaseDocument restates its archive's payload content, so its cap equals
 * the DYM total-uncompressed budget (`WORKSHOP_DYMOD_LIMITS`).
 */
export const RELEASE_DOCUMENT_MAX_CANONICAL_BYTES = 18 * 1_024 * 1_024;
/** Canonical ReleaseDocuments, including historical evidence, share one browser budget. */
export const REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES = 160 * 1_024 * 1_024;
/**
 * The records of one archive (`WORKSHOP_DYMOD_LIMITS.archiveEntries`), so a
 * ReleaseDocument holds every entry its archive does. It admits the largest
 * Tavern JSON import (4,096 entries) beside the manifest, README and styles;
 * the archive's byte budgets bound what those records hold. A single document
 * is not the installation.
 */
export const RELEASE_DOCUMENT_MAX_ENTRIES = 4_608;
