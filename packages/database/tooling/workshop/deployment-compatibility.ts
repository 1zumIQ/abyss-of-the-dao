export const workshopDatabaseCatalogManifestSha256 =
  '0ddd46ccb06c0db9dd38becf4265cee8a72dfd5b5ca6a31f9daeea8b34da5d19';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '09bdf9e15a12feea1c1db9481dbf5aa88fa3354190d8203d46df12bc12022f5b';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
