export const workshopDatabaseCatalogManifestSha256 =
  'cc29b1d6c61eac533ac364bb4720a9033f2d8a7bf3a7fbd8f652411958816fb4';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'eccaf337f618b03711f8c8e1cf9f5f2da546f542a02fc8faca330682c377b46a';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
