export const workshopDatabaseCatalogManifestSha256 =
  '15890661348425594e7864bbfca47c5ed742bd690c528756d70a18e4d42f3adb';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6ddf9596914bf3e37eda5e53e6ddf27a9e4809ca43be09ac1c4ccc8ffc0d22c6';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
