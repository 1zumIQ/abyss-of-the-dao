export const workshopDatabaseCatalogManifestSha256 =
  'a89cceb98bd1174c7354e281bf1230694b5baf874f3e7ae77cdd0f5cce65f03f';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'a0b717f20ab91a299cd7c51108d9e69f40611d58e70ed0ad945801eba620710e';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
