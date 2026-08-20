export const workshopDatabaseCatalogManifestSha256 =
  '78aa4af547b100a4765b0b8ea4bb90a7200f2a2a473b4033563041695091cfae';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '7463fecf7476b1ab136edbed03f70935c0a6b5e8f24b7ba319079f7602479e05';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
