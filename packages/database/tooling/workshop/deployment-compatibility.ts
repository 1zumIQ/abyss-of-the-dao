export const workshopDatabaseCatalogManifestSha256 =
  '030f29cc141a39d6925a8644697aa23cf57a670c0f18c8ec0bd5e8162aafa45a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '6bf88f851af71a4c3faeaa3bc07bece1ae833f1b273a8789ab7514a9c05ca413';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
