import 'server-only';

export type RedisExpiry =
  | { seconds: number; milliseconds?: never }
  | { seconds?: never; milliseconds: number };

/** Provider-neutral atomic string commands used by business repositories. */
export interface RedisStringStore {
  get<T = unknown>(key: string): Promise<T | null>;
  setIfAbsentWithExpiry<T>(
    key: string,
    value: T,
    expiry: RedisExpiry,
  ): Promise<boolean>;
  getAndDelete<T = unknown>(key: string): Promise<T | null>;
}
