export const workshopDatabaseCatalogManifestSha256 =
  'cbdf0b0bdd5090d529dee7e1702a3362bb638d0a53dbd76de244b42a0423a61a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'fbb971663192d5dd1d1eaca54778bfab894582e6a0295170d4bc98f85aef64ad';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
