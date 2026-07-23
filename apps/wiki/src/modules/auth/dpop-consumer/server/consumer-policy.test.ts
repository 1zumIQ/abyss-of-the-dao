import { describe, expect, it } from 'vitest';

import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_MAX_BATCH_DELTA,
} from '@daoyuan/catalog/applause/domain';
import { WIKI_APPLAUSE_CONSUMER_POLICY_ID } from '@daoyuan/auth/contracts';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY,
  getConsumerPolicy,
  matchConsumerPolicyResource,
} from './consumer-policy';

describe('DPoP consumer policy registry', () => {
  it('fixes authority, lifetime, quotas and rate limits on the server', () => {
    expect(getConsumerPolicy(WIKI_APPLAUSE_CONSUMER_POLICY_ID))
      .toBe(WIKI_APPLAUSE_CONSUMER_POLICY);
    expect(WIKI_APPLAUSE_CONSUMER_POLICY).toEqual({
      id: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      audience: 'urn:daoyuan:wiki:applause:v1',
      scope: 'applause:quota:read applause:write',
      attemptTtlSeconds: 300,
      tokenTtlSeconds: 300,
      proofMaxAgeSeconds: 60,
      proofClockSkewSeconds: 5,
      resources: [
        { method: 'POST', path: '/api/v1/characters/applause' },
        { method: 'GET', path: '/api/v1/characters/applause/quota' },
        { method: 'HEAD', path: '/api/v1/characters/applause/quota' },
      ],
      quota: {
        accountDaily: APPLAUSE_DAILY_QUOTA_THRESHOLD,
        characterDaily: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
        maxBatchDelta: APPLAUSE_MAX_BATCH_DELTA,
      },
      rateLimit: {
        maxRequests: 120,
        windowSeconds: 60,
      },
    });
  });

  it('matches only exact registered method/path pairs and ignores query for htu routing', () => {
    expect(matchConsumerPolicyResource(
      'GET',
      '/api/v1/characters/applause/quota?characterId=52',
    )).toBe(WIKI_APPLAUSE_CONSUMER_POLICY);
    expect(matchConsumerPolicyResource(
      'POST',
      '/api/v1/characters/applause',
    )).toBe(WIKI_APPLAUSE_CONSUMER_POLICY);
    expect(matchConsumerPolicyResource(
      'GET',
      '/api/v1/characters/applause',
    )).toBeNull();
    expect(matchConsumerPolicyResource(
      'POST',
      '/api/v1/characters/applause/quota',
    )).toBeNull();
  });
});
