export const workshopDatabaseCatalogManifestSha256 =
  '0c6ec658783a32ce77faf114034810e26611deb94fefa0c7a00269d6d02075b3';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '4bb5ac315e9696e9ae060dc1e6e067389b55aaa6f7a7cb3d2b287953405fcade';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
