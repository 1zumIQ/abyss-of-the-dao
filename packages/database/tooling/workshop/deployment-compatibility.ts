export const workshopDatabaseCatalogManifestSha256 =
  'ddf2e64554de3378cc8dfccda496b9182e88d4bd1c6e7c62df3e544983c436f2';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '57a6c7f500a36af4e7200f9e92cac5c65408f3621aaf6ece4b0a5a2719c8e8cc';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
