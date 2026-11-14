import {
  WORKSHOP_LOCAL_JSON_MAX_ENTRIES,
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
} from '@daoyuan/domain/mod-content';

export const LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 = Object.freeze({
  ...WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  localEntries: WORKSHOP_LOCAL_JSON_MAX_ENTRIES,
});

export const localSnapshotResourceNames = [
  'utf8-bytes',
  'json-depth',
  'local-entries',
  'json-nodes',
  'string-utf8-bytes',
] as const;

export type LocalSnapshotResourceName =
  typeof localSnapshotResourceNames[number];
