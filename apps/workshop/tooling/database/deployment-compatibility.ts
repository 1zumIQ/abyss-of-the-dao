export const workshopDatabaseCatalogManifestSha256 =
  '8ba35049ba978c4e4600c07aaaf20fb84bd5214015047e5dfd2ea569827e41a5';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6de3716311c2ed509c00c4b12b4ad32ea3f78db34ef42a13ad0e644b84e69658';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
