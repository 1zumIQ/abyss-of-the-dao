import 'server-only';

import type { RedisHashStore } from './contracts/redis-hash-store';
import type { RedisScriptRunner } from './contracts/redis-script-runner';
import type { RedisStringStore } from './contracts/redis-string-store';

/** Complete provider-neutral Redis capability set for composition roots. */
export interface RedisStore extends RedisStringStore, RedisHashStore, RedisScriptRunner {
  /** Commands in one logical operation share its configured deadline. */
  runOperation<T>(operation: () => Promise<T>): Promise<T>;
}
