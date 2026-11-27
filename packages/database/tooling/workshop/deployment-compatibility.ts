export const workshopDatabaseCatalogManifestSha256 =
  'd6302b1dc4ffabcec5c6f60bd3d38a219f1c06024759774ce5651f0282210bcb';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'e6c510f59f28e3b7c43dfa2d86b9955e44f054561c67bdb9533f936f3fee8054';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
