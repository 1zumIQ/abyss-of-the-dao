export const workshopDatabaseCatalogManifestSha256 =
  'd42a53af5bccb038be7a881c6f6aa6597bda79365acc496518a1f550738a8136';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '29eb7ca5ba3fb5b52bc0d00341b5e85486d8b2bc9771523f365012826557184c';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
