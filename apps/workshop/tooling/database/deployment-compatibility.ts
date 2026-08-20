export const workshopDatabaseCatalogManifestSha256 =
  'babed8b45f8fb7cdb605713162ce6fb827e8c850beecfa154d8f6828e8260122';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '221c156a191f4845110ff490a9b7e18b948f60aa65924513ef9de24075a84498';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
