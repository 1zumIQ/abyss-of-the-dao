export const workshopDatabaseCatalogManifestSha256 =
  'd5bbd9402319d39dc20f80ccec7b5aa0aac1f764de95f13febfd3205b71010d4';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'c0e5e3fc6566d05f6204e8cf7882ae8b415bb6aff4240beb9d82a97c1ab5f117';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
