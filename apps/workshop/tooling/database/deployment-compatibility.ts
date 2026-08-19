export const workshopDatabaseCatalogManifestSha256 =
  '7b2560700aa74f68983939f614032c57682f46cc644f5cb162a0151376389ffa';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  '5ba34335dcab64d705438066481af3698f0d3ec36e2f1a8b7769d496658da38a';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
