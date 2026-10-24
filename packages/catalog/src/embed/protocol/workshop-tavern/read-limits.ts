/** Host observations have their own capacity; durable and write budgets stay unchanged. */
export const WORKSHOP_TAVERN_READ_LIMITS = Object.freeze({
  snapshotBytes: 64 * 1_024 * 1_024,
  entries: 16_384,
  text: 4 * 1_024 * 1_024,
  // Entry, Regex, card and preset names can carry extension-managed metadata.
  name: 65_536,
  worldbooks: 1_024,
  worldbookNames: 16_384,
  keywords: 1_024,
  keyword: 16_384,
} as const);
