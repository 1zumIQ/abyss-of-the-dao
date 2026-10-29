export const workshopDatabaseCatalogManifestSha256 =
  '3f7ab6d218edbd0ac32e50d9a130961915304b68cd9481c4dd5d2452627a0f71';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '912469de74ef30a2c129055e118278b1ed113220fd8d950aa88557d477f1734f';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
