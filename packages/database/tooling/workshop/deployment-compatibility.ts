export const workshopDatabaseCatalogManifestSha256 =
  '3b74b8620be9104ea8f29317db8cc5d8459801d465dd58fabee4ff306b4ec7b4';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6b83e728e568ddeface9f86b9d1daf5117ae73fa8c0124da98b2f0962ad3a97d';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
