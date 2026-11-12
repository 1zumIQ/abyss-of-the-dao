export const workshopDatabaseCatalogManifestSha256 =
  'e644ed30c6d32253ca92e84736a6171b7ab4c5bf10252e808e2e221561e76f52';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'e82d5871d2078f77a8e02ea20dcb565e6961e547ad288d33750795f746f95534';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
