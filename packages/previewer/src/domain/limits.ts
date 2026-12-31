import * as z from 'zod';
import {
  WORKSHOP_LOCAL_JSON_MAX_ENTRIES,
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
} from '@daoyuan/domain/mod-content';

export const LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 = Object.freeze({
  ...WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
  localEntries: WORKSHOP_LOCAL_JSON_MAX_ENTRIES,
});

/** The safe diagnostic a decoder can send to the UI when a resource budget is exceeded. */
export const localSnapshotResourceViolationSchema = z.object({
  resource: z.enum(['utf8-bytes', 'json-depth', 'local-entries', 'json-nodes', 'string-utf8-bytes']),
  limit: z.number().int().nonnegative().safe(),
  actual: z.number().int().nonnegative().safe(),
  stage: z.enum(['file-preflight', 'decoded-input', 'json-structure']),
});
