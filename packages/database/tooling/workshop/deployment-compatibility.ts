export const workshopDatabaseCatalogManifestSha256 =
  'f0063d96628df4b9427e9ede87855ea3f03d3496f4770eafb766405148a05b9c';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '48613dce41aae8f5c2f89ff002538d626771de5728091054dfda99190b515f00';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
