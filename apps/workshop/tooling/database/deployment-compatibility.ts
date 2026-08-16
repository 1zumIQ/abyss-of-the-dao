export const workshopDatabaseCatalogManifestSha256 =
  'bbc9b5523d0fe2e4e865686904763cca4c7f44a85c5b0580729426a0a5874137';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '075dad90d6ef2b2c9d7298133070db89dfb9472eedbe73bd18dfa188be04590c';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
