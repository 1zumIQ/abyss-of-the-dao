export const workshopDatabaseCatalogManifestSha256 =
  '20993bb0bd8e27a656a3dc493ff94ba7a5dc426c4d23fa78507fbce992cf92ac';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'c550c6efb48550a031beea23c3fda8c987e248133cc9b1979ae1d3a9afa71a3b';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
