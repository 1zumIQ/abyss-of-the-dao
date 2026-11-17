import { describe, expect, it, vi } from 'vitest';

import { WIKI_APPLAUSE_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import type { RedisStringStore } from '@daoyuan/redis/server';
import { DPOP_PROOF_REPLAY_TTL_SECONDS } from './policy';
import { createRedisDpopReplayPort } from './redis-replay';

describe('Redis DPoP replay port', () => {
  it('uses the existing proof key and TTL for a single atomic claim', async () => {
    const setIfAbsentWithExpiry = vi.fn<RedisStringStore['setIfAbsentWithExpiry']>()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const replay = createRedisDpopReplayPort({ setIfAbsentWithExpiry }, 'preview');
    const claim = {
      policyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      jkt: 'j'.repeat(43),
      proofId: 'proof_jti_1234567890123456',
      ttlSeconds: DPOP_PROOF_REPLAY_TTL_SECONDS,
    };

    await expect(replay.claimProof(claim)).resolves.toBe(true);
    await expect(replay.claimProof(claim)).resolves.toBe(false);
    const write = [
      'daoyuan:auth:preview:dpop-proof:v1:2b6e2f35bbaa41a031ef60cdf74dd0e9f51103873db134e282408a11a1a50402',
      '1',
      { seconds: 71 },
    ];
    expect(setIfAbsentWithExpiry.mock.calls).toEqual([write, write]);
  });
});
