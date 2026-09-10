export const workshopDatabaseCatalogManifestSha256 =
  'b7c178406a9f215e52fd0cedc2462b15b7f3d02e79a89dd94042a9130e397d96';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '9b98073d6f285edbf1c71f27327190c5b77bbc61ebb36202da5611309f3b5a93';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
