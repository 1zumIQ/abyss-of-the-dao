export const workshopDatabaseCatalogManifestSha256 =
  'ddc62e0290408242da7add14933967c4dc68ba29b1fa39a93a035ffa3ddd37c9';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'b5e0622633201d70107bfb5f66c633e6ce1aeba37887a3bfc3181cbcbf3910e0';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
