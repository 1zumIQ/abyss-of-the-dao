export const workshopDatabaseCatalogManifestSha256 =
  '9fefd2537fd0b151b87402e27669f6f47683fd5521d3367b43b20431a7f0b01b';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '16c0aa4a924884896bbc52ee1a1a8cf345e44423f4604f8841c796f258ebfb84';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
