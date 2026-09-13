export const workshopDatabaseCatalogManifestSha256 =
  'd966c62b96ad760b178750205124e1e57f25ede794c3ff6ad078af01d6bdbe5e';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'f7f35b5a350650a62cb441d33586458275add7666573f400036132e2c1870945';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
