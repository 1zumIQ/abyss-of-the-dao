export const workshopDatabaseCatalogManifestSha256 =
  '3cdb8118c649837a9f38a7980cc9656ed7e8a2fc58e2d4853ea97a7b63e86983';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '16dd27e6c9538c7b4e0b425f4dec16d6cb7fe18e0cc185a709fe8991629f6354';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
