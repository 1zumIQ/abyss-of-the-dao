/**
 * Host observations add read-only aggregate budgets. `snapshotBytes` is the
 * canonical UTF-8 ceiling of the current snapshot Envelope; it counts the whole
 * character, not transferred artifacts, so a projected target must still fit.
 * Per-field capacities are `WORKSHOP_CONTENT_LIMITS`.
 */
export const WORKSHOP_TAVERN_READ_LIMITS = Object.freeze({
  snapshotBytes: 160 * 1_024 * 1_024,
  entries: 16_384,
  worldbooks: 1_024,
  worldbookNames: 16_384,
} as const);

/** The longest identifier a Tavern host message, plan, snapshot or diagnostic carries. */
export const WORKSHOP_TAVERN_IDENTIFIER_MAX_LENGTH = 256;
