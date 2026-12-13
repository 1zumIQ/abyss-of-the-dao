export const workshopDatabaseCatalogManifestSha256 =
  '16597f1d35893bde884493d004baa635932f898e6707d466f469e05d364dd3db';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'd749d3a0c22eab9f26c6ce88ff6f7dcf15462a6a32ec639d01360f536b6792d1';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
