import 'server-only';

import type { RedisHashStore } from './contracts/redis-hash-store';
import type { RedisScriptRunner } from './contracts/redis-script-runner';
import type {
  RedisExpiringValueStore,
  RedisStringStore,
} from './contracts/redis-string-store';

/** Complete provider-neutral Redis capability set for composition roots. */
export interface RedisStore
  extends RedisStringStore, RedisExpiringValueStore, RedisHashStore, RedisScriptRunner {}
