import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';

/**
 * Host observations add read-only aggregate budgets. Per-field capacities come
 * from the shared content limits, so every installed entry can be read back.
 */
export const WORKSHOP_TAVERN_READ_LIMITS = Object.freeze({
  snapshotBytes: 64 * 1_024 * 1_024,
  entries: 16_384,
  worldbooks: 1_024,
  worldbookNames: 16_384,
  text: WORKSHOP_CONTENT_LIMITS.text,
  name: WORKSHOP_CONTENT_LIMITS.name,
  keywords: WORKSHOP_CONTENT_LIMITS.keywords,
  keyword: WORKSHOP_CONTENT_LIMITS.keyword,
} as const);
