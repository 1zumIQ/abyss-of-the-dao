export const workshopDatabaseCatalogManifestSha256 =
  '26fff41109e9f00b19a6c8aed71a8bdcd91c439ad7a297342f0ebf458d28507a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '78259ea25a81193cebab9a9a78ca624bb6403f421061aa2ffa177d4a6c4a7c44';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
