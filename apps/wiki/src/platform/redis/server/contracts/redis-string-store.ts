import 'server-only';

export type RedisExpiry =
  | { seconds: number; milliseconds?: never }
  | { seconds?: never; milliseconds: number };

/** Provider-neutral atomic string commands used by business repositories. */
export interface RedisStringStore {
  get(key: string): Promise<unknown | null>;
  setIfAbsentWithExpiry(
    key: string,
    value: unknown,
    expiry: RedisExpiry,
  ): Promise<boolean>;
  getAndDelete(key: string): Promise<unknown | null>;
}

/** Replaceable expiring values used by materialized read caches. */
export interface RedisExpiringValueStore {
  get(key: string): Promise<unknown | null>;
  setWithExpiry(
    key: string,
    value: unknown,
    expiry: RedisExpiry,
  ): Promise<void>;
}
