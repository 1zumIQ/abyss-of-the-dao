export const workshopDatabaseCatalogManifestSha256 =
  'f48cfbe6ddaf630c18f2d267ed99298704bfe99433be27f9c21818f8a48c90dc';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '9976bcc39cb79b675e15420bee27b7c37b13640cf7794bd264eaf9165205ef97';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
