export const workshopDatabaseCatalogManifestSha256 =
  '9430ac8ceeaadb3c48aaa56abccf69d0d507ab656bd1ca3bdb8ef6e030cf73ad';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'af145eb8112986c6729083e3cdcbdbe01a876381f9cbcf5ab67c7c42610a6686';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
