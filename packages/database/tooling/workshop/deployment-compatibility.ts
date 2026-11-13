export const workshopDatabaseCatalogManifestSha256 =
  'b48bffb31db5de83d3f7f77a9543b796f3cfb81fe809e31febf37096e8346038';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'bbe701545f3eb3e2cf97e5afff0b6482e319917d90cbe4aacfb70aba862a2486';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
