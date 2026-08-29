export const workshopDatabaseCatalogManifestSha256 =
  '23d3b5f14e5811acb4edeff4aa878bf783eb5d50ae97b148ed9dd98a7e75fbb7';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'dfd4d5c7edf3092dc3f2c0bce00a6900f753f3e676dc4946660391e9e4ad5249';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
