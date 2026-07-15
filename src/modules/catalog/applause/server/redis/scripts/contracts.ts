export const APPLAUSE_WRITE_SOURCE_DENIED = 0 as const;
export const APPLAUSE_WRITE_APPLIED = 1 as const;
export const APPLAUSE_WRITE_GLOBAL_DENIED = 2 as const;
export const APPLAUSE_WRITE_ACCOUNT_DENIED = 3 as const;
export const APPLAUSE_WRITE_FAILURE = -1 as const;

export const APPLAUSE_QUOTA_READ_OK = 1 as const;
export const APPLAUSE_QUOTA_READ_FAILURE = -1 as const;

export const APPLAUSE_GLOBAL_LIMIT_FIELDS = Object.freeze({
  bucket: '_:rl:global:v1:bucket',
  writes: '_:rl:global:v1:writes',
  deltas: '_:rl:global:v1:deltas',
});
