export const LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 = Object.freeze({
  utf8Bytes: 16 * 1024 * 1024,
  jsonDepth: 32,
  localEntries: 4_096,
  jsonNodes: 200_000,
  stringUtf8Bytes: 4 * 1024 * 1024,
});

export type LocalSnapshotResourceLimitsV1 =
  typeof LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1;

export const localSnapshotResourceNames = [
  'utf8-bytes',
  'json-depth',
  'local-entries',
  'json-nodes',
  'string-utf8-bytes',
] as const;

export type LocalSnapshotResourceName =
  typeof localSnapshotResourceNames[number];
