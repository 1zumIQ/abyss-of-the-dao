export const workshopDatabaseCatalogManifestSha256 =
  'fbe79cff8d81e4b3c8c6d4bfe9155099eb1ba71fef3b8dd71b3cc7838f8cae00';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '64c1d08d0f1afb7f847066b7bcb8ee1ceb69101be23c15e19b0c3d93a46b77cb';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
