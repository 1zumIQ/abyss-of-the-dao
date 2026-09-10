export const workshopDatabaseCatalogManifestSha256 =
  '0404f47274b33643a62ca836d4ae630e7f6889dc5f93740508a1995273bc1d4d';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6038526e198ee91fb02f14a1b99a427c416d12030a3e9beb0fc6e14c460770c0';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
