import 'server-only';

/** Provider-neutral multi-field hash snapshot read. */
export interface RedisHashStore {
  hmget<T extends Record<string, unknown>>(
    key: string,
    ...fields: string[]
  ): Promise<T | null>;
}
