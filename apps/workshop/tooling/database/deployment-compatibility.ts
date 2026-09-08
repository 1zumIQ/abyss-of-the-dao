export const workshopDatabaseCatalogManifestSha256 =
  '487166269ed61c5a1c8b723811d3d2d4b574c1dd2b243edc1f70442f04a30bbc';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'dbd6b3fc8b16c8d63817b2978509fafca6c6ab3819741d44d987bc42cf1e6774';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
