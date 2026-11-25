export const workshopDatabaseCatalogManifestSha256 =
  '349c36814bfc1ed79a78f4643abb89e11e988046d7e6b4076fcfb02261369393';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '883eb20bdf20b845d513c294dc8335fde1706ce2f8314eec44b4600d9ac015bb';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
