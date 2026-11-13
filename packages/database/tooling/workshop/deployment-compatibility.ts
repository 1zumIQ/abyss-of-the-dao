export const workshopDatabaseCatalogManifestSha256 =
  '40cfc65cfd2ae00651a6cfbf5a9742905b37b5a61ed3609226fecea43ffe1013';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'beb7b15280235b2ed589f0a41ea20535910f775c6fe7ca21f56eb48027e22f17';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
