export const workshopDatabaseCatalogManifestSha256 =
  'c29dd88b59c5bcbe0a367bc1aac5d719a6ce3f5eb3aaf65a0b9052519888797a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '5b368024424c74f5a660f4c1f7bea36f77e8b4a02f2b80dbbdf25d466b04db13';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
