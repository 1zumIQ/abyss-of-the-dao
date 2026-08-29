export const workshopDatabaseCatalogManifestSha256 =
  '50bef969108c2b2a2d40fd1cb3452bff29af6b376148a276a9d1534441d6a893';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '9b1b2d5451c6d35768df7c7106bb6f6575152df1ec3bf481a91383250d86bcff';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
