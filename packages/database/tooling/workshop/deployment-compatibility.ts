export const workshopDatabaseCatalogManifestSha256 =
  'b15ca3b829b9c15fcc2939309b2237a99e0dd5ebcb6ad6c825ae5ace1de65299';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'd27466051de2733973206fc52450be0759c3f8ce3e6bc474705b221160aa8545';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
