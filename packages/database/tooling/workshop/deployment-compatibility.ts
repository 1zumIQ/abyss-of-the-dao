export const workshopDatabaseCatalogManifestSha256 =
  'a6b97d0a0168c719cfcd00f30e7774911222623aeab21c61ce88045a19bc9d1f';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '3a177e6bead65767bb95a49db9195f29be83c6e2518d5bd4b86bbf8e7a138e54';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
