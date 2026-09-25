export const workshopDatabaseCatalogManifestSha256 =
  'f6f71811fb24c900767d04b3cbb0a80d9eccf81105e2c99e2a401f2fc350113e';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '19b931c3dcaeee49eab95a089ea7dcb5b95685535cf7df722eac56f3fed8fd1a';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
