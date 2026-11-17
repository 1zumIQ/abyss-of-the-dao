export const workshopDatabaseCatalogManifestSha256 =
  '8eeec49230234aff6fc28bdfb4555beba337d48c472be529268df03d838ad717';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '07bc8d8b8bcaa0e448063fc794f3f446a5700e64ac4c313202a00e4530155c05';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
