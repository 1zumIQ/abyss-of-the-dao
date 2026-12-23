export const APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION = 1 as const;

export const APPLAUSE_WRITE_BUDGET_FIELDS = {
  minute: '_:budget:v1:minute',
  batches: '_:budget:v1:batches',
  delta: '_:budget:v1:delta',
} as const;

/**
 * Why a script refused to answer. The scripts and the parser of their replies
 * ship in one build, so a reason is added in the Lua source and here together.
 */
export const APPLAUSE_SCRIPT_FAILURE_REASONS = [
  /** The arguments break the command contract or a batch limit. */
  'command-invalid',
  'clock-unavailable',
  /** Redis refused the account key's read, such as for a key of another type. */
  'account-read-failed',
  /** The account's stored day state does not decode. */
  'account-state-invalid',
  /** The stored minute budget is malformed or partial. */
  'write-budget-invalid',
  /** A stored count is malformed, or the batch would overflow it. */
  'stored-count-invalid',
] as const;

export type ApplauseScriptFailureReason = (typeof APPLAUSE_SCRIPT_FAILURE_REASONS)[number];
