export const workshopDatabaseCatalogManifestSha256 =
  '46aec17a0f8ccc678384bd021df5e80285a9a86d2ab088ae5038f29cc18af135';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '8732fa8bbbd639dbefefeb696a332f846be89e8d38145683100a661dba431a30';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
