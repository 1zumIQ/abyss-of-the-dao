export const workshopDatabaseCatalogManifestSha256 =
  '1a020d26866cc4b14fe8f57f8acc484c455ab3f237e5b4f5e0cf9215581f646b';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'e195cf5b376e9b33fbbaef7139d05a6241d0e77fab78653f2f8d113ba0e83606';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
