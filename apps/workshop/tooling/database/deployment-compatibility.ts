export const workshopDatabaseCatalogManifestSha256 =
  '01da66d04d6e157207cb21e39d67ba2ad36707b80881b603f395a1b83c49194c';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '59a25f7edaf1f327cec158d52892db583a92d70c69c16673a26dc45bbc6273af';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
