export const workshopDatabaseCatalogManifestSha256 =
  '4779e4275dbd6fcfe9a2f93606844ea61d089347cf449e988b01b33299108446';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '60ce8bf6cd1777394197d26dff82d9b0b00b3f8c8d280f7e05569b1585732317';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
