export const workshopDatabaseCatalogManifestSha256 =
  'c55eca77d8896e57315ef9d2ffa5febf2d5ec154df0836cea5e56506fd4b8655';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'f60b64faf329ade5034d29c5f56f97a97b2f416dbf1338dc7442a6ece6585c56';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
