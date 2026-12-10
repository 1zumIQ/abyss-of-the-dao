export const workshopDatabaseCatalogManifestSha256 =
  'b6de77c7cd5dec29a1a91df128c0ca7105f980d144902c2b9a9a005393d423a6';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '55e75785c00998ca8748791360f6875bc50f81acb9321f19c2411317d823f935';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
