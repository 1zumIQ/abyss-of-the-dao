export const workshopDatabaseCatalogManifestSha256 =
  '208cbdab84db3df3b8130b0fb7e0f62c82ffdaf06508ff7f62e37e1cd3df8b2b';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '78652c7502090cd144da51df884d96e08f0594d9400d31db781b89b6b6b0e0e4';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
