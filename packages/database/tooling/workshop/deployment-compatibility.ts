export const workshopDatabaseCatalogManifestSha256 =
  'a1dddb0749a9de7df736e047eca06c7bffc34a2f0fa39aec3aef479f46aecd78';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '8e6b851aecc6fe9568bf544cfed9e937f6a1c6fecab968b8c232fd459bbe4893';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
