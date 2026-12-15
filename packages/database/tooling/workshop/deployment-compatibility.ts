export const workshopDatabaseCatalogManifestSha256 =
  '65e7a5e1ff7b44bef8f7d07e3143133353746b299f40c7cc7b8228579a833ce8';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'd9ddd2616c92c905464e1f3dc0745c1c52acc9f32c0db36a383b835b595d7f33';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
