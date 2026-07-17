import 'server-only';

/** Provider-neutral multi-field hash snapshot read. */
export interface RedisHashStore {
  hmget(key: string, ...fields: string[]): Promise<Record<string, unknown> | null>;
}
