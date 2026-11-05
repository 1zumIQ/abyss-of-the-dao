export const workshopDatabaseCatalogManifestSha256 =
  '1944fcdba2c5170ba1ba52e8e72894dbd7de2dc1d09c4ff9d9e030d9abfee6d0';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '95bf4e1c8db69fd174a2a9738de76d642394c7c30b07f8078651bfeeeb238874';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
