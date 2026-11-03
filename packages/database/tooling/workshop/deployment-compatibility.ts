export const workshopDatabaseCatalogManifestSha256 =
  '0fc01636cbd1f8700da39b8599c37f8f5b7ab9152f9f47e7d80c42cba68bfa02';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'acb17e3b55d98f5318d31ed7ac3032b621423a0a5b2a540d0a7d1c08ca6419f6';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
