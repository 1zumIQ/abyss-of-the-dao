export const workshopDatabaseCatalogManifestSha256 =
  'da393054b15aa2a3a2d2ba23d93a461fdce17e509d30c05e9d9929a6d376eca7';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '52fb0e4857f5d6cadba7e80b94864fddda0f3d38ba8b731218980299876c9bc4';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
