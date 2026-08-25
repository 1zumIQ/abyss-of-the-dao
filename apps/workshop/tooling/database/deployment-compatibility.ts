export const workshopDatabaseCatalogManifestSha256 =
  'f8e6404d31694820081f91f4c93397a9587756c5d22b1b1ebc1b58bc34fd884a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '759e58514dfd4ffa2bc176cbc3875809a8a8d7f404f121e40596fa6bea210fec';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
