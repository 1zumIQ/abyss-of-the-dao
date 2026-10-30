export const workshopDatabaseCatalogManifestSha256 =
  '7e2c89d9bc7487e3ba7bd4309f3fe21ae9724a7a3d525890f8f328f8ceef6f1f';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '163a0af61ac880fa3d44e7e0ff1f316c926db49d0ff4659bc67a0d32efd9f0fb';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
