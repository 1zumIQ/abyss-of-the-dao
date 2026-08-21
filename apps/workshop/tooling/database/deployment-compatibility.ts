export const workshopDatabaseCatalogManifestSha256 =
  '4b7e185244e6fcfc98fe0a1c9d6bcc4eff4bc7438bbe2ed94da80b78acb0007a';

// Runtime providers assign provider-local object owners. Remote structural
// parity strips only owner and ACL fields; ownership is verified separately.
export const workshopDatabaseRuntimeCatalogManifestSha256 =
  'f1e0010ca646214278cee3c1c50545d3c4b0ee884b1ceacf564d0ffedbd38910';

export const workshopCloudflareDatabaseCompatibilityTag =
  `workshop-db-${workshopDatabaseCatalogManifestSha256.slice(0, 32)}`;
