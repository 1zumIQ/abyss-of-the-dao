export const APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION = 1 as const;

export const APPLAUSE_WRITE_BUDGET_FIELDS = {
  minute: '_:budget:v1:minute',
  batches: '_:budget:v1:batches',
  delta: '_:budget:v1:delta',
} as const;
