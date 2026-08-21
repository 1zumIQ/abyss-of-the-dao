export const workshopDatabaseCatalogManifestSha256 =
  '07087c96c6b34b262dbb5ec08b1e7e9e3171418f60b38e9016829389342f6993';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '09336ebbf71f0c898d11738cbc9d922a5ea447c2ac31d6522c2c4f1b8fc1fbdd';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
