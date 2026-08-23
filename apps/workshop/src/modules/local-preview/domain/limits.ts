import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@/modules/content/domain';

export const LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 = Object.freeze({
  ...WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  localEntries: 4_096,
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
