import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '../workshop-content-text';

/** Host observations retain their aggregate budgets while sharing content name capacity. */
export const WORKSHOP_TAVERN_READ_LIMITS = Object.freeze({
  snapshotBytes: 64 * 1_024 * 1_024,
  entries: 16_384,
  text: 4 * 1_024 * 1_024,
  // Entry, Regex, card and preset names can carry extension-managed metadata.
  name: WORKSHOP_CONTENT_NAME_MAX_LENGTH,
  worldbooks: 1_024,
  worldbookNames: 16_384,
  keywords: 1_024,
  keyword: 16_384,
} as const);
