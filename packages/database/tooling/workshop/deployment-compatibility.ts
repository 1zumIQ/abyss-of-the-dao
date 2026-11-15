export const workshopDatabaseCatalogManifestSha256 =
  'f74e13c72e53b7bbe0daef5a4aacb84a3fc04e4bac01456f4320c3568f65b7f2';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'b747278dc3f16d1866bc6740f4c0233884054cd1974d28d633cb0c910edabc90';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
