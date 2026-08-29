export const workshopDatabaseCatalogManifestSha256 =
  '587319260bc698d4b3243ae39320db8fc2c57772cadac9e55a1e678c23fbfc34';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '1527e0465543ed118ce0423f629ba225721bf210007ac805f1295a44794ff253';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
