export const workshopDatabaseCatalogManifestSha256 =
  '4383767d0dd58f26c429715d0afe6fa7d2216a6098f1a2cc877fb7ffd832a80b';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6c1d2c02cd329977a49751d22c5da9643795095f8ccb7daf57afe0b45afb06d6';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
