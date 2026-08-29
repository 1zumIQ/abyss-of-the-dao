export const workshopDatabaseCatalogManifestSha256 =
  'de3be428aa3e086caa00edb7226711aeb4aea0755ac9c30ff6ce6743d9f3d5bd';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'ae9bb4eacf8205b3ffeded43aaa52f538a4f7d169241a2bad95628278213f83a';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
