export const workshopDatabaseCatalogManifestSha256 =
  '8639b5f7810139ecc2b7d3377cc84e5f02cb7be3b9478f2ae97859a968106100';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '034c609a298f66a314571213151e60f8c5cb11befe451fade1be16ce5c7c8508';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
