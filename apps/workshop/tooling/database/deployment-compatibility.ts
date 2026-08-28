export const workshopDatabaseCatalogManifestSha256 =
  'e0b96467932477e0899c89062be9bc8ac32182851a7ba57bfa99e11209e7b6a0';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'bd94e12f4c82611c34bbf15ce39be094cbced7aea64c5efbd6bc60af7eab9cc5';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
