export const workshopDatabaseCatalogManifestSha256 =
  'b4ddb179a8d821a3c3c98adf065bf382f8b14402b70820d3eafecf9c5b1517c7';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '70d0d72ce3164e92547ad7636653ae833feed22915099d796e4676f9eea900ef';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
