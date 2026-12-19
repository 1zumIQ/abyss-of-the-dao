export const workshopDatabaseCatalogManifestSha256 =
  '786e99443cb05a7363b4f4e5471a48dde67423176c77974495f1ef12eeec5bec';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'ac37fa363e3b0fbfd6929ec55c37c60515937a2fbe662907a19dfa9b3a845aa1';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
