export const workshopDatabaseCatalogManifestSha256 =
  '62c906aeaedeac5914e3ef687f2c14055e2d8a6a277bbd760f6c22cb7aa7979c';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'c753827ab6037e99379eeff8bc124dfb6cdcc4d09a450825d1ea31bf4b1d1850';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
