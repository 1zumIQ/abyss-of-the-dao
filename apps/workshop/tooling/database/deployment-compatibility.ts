export const workshopDatabaseCatalogManifestSha256 =
  '0a278fb2052daa6ba8dcc07554e6e6731cf36a0a799322ab6bc8e454fc4a41ff';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '7d8b825d30368fad28863906f60c9f233fc157699167e34426050e03eacc939e';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
