import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';

/**
 * Host observations add read-only aggregate budgets. `snapshotBytes` is the
 * canonical UTF-8 ceiling of the current snapshot Envelope; it counts the whole
 * character, not transferred artifacts, so a projected target must still fit.
 * Per-field capacities come from the shared content limits.
 */
export const WORKSHOP_TAVERN_READ_LIMITS = Object.freeze({
  snapshotBytes: 160 * 1_024 * 1_024,
  entries: 16_384,
  worldbooks: 1_024,
  worldbookNames: 16_384,
  text: WORKSHOP_CONTENT_LIMITS.text,
  name: WORKSHOP_CONTENT_LIMITS.name,
  keywords: WORKSHOP_CONTENT_LIMITS.keywords,
  keyword: WORKSHOP_CONTENT_LIMITS.keyword,
} as const);
