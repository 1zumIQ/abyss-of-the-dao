import { describe, expect, it } from 'vitest';

import { WIKI_APPLAUSE_CONSUMER_POLICY } from '@daoyuan/auth/server/dpop-consumer';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_MAX_BATCH_DELTA,
} from './contracts';

describe('Applause DPoP consumer policy', () => {
  it('grants exactly the Applause quotas to DPoP consumers', () => {
    expect(WIKI_APPLAUSE_CONSUMER_POLICY.quota).toEqual({
      accountDaily: APPLAUSE_DAILY_QUOTA_THRESHOLD,
      characterDaily: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
      maxBatchDelta: APPLAUSE_MAX_BATCH_DELTA,
    });
  });
});
