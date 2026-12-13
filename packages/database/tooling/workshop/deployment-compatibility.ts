export const workshopDatabaseCatalogManifestSha256 =
  'ceadf57deba118b38f844977d30824ccfffa7acbca721f316093565d47d7ebff';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'cf87fe7ae3b1bc533136a97db61165b177c09dfb0109287a6c7717a040f68ec3';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
