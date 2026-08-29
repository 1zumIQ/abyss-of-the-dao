export const workshopDatabaseCatalogManifestSha256 =
  '8ff3f59ae5edbf855de42762e2e02a3606eb355a8ed9c3247100e016b6b2261c';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '84fb8ad062c3b62375298a5a3338cb167dd6dbe9224d0100bbafe735168c2f37';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
