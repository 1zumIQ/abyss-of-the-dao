import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

/** The Wiki's switches in the environment's Workshop Flagship app. */
type WikiFlagKey = 'workshop-wiki-browsing' | 'world-map';

export type WikiFlags = { getBooleanValue(key: WikiFlagKey, fallback: boolean): Promise<boolean> };

const recordOnce = createRepeatedFailures<string>();

/** An unreadable flag is off, which every request that asks for it repeats until it can be read. */
const flagOff = (flag: WikiFlagKey, reason: 'flags-unbound' | 'flag-unreadable', error?: unknown) => Effect.sync(() => {
  recordOnce(`${flag} ${reason}`, (suppressedRecords) => logWikiServerFailure({
    event: 'wiki_feature_flag_unavailable',
    operation: 'read_feature_flag',
    reason,
    flag,
    suppressedRecords,
  }, error, 'warning'));
  return false;
});

export const wikiFlagEnabled = Effect.fn('wiki.flags.read')(function* (flags: WikiFlags | undefined, flag: WikiFlagKey) {
  if (flags === undefined) return yield* flagOff(flag, 'flags-unbound');
  return yield* portStep(() => flags.getBooleanValue(flag, false)).pipe(
    Effect.catch((error) => flagOff(flag, 'flag-unreadable', error)),
  );
});
