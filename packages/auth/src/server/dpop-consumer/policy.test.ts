import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  isDpopConsumerRequest,
} from '@daoyuan/auth/contracts';
import {
  DPOP_CONSUMER_POLICIES,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_PROOF_REPLAY_TTL_SECONDS,
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  dpopConsumerPolicySchema,
  getDpopConsumerPolicy,
  matchesDpopConsumerResource,
} from './policy';

describe('shared DPoP consumer policies', () => {
  it('owns one immutable definition for each registered consumer', () => {
    expect(Object.keys(DPOP_CONSUMER_POLICIES).sort()).toEqual([
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ]);
    expect(getDpopConsumerPolicy(WIKI_APPLAUSE_CONSUMER_POLICY_ID))
      .toBe(WIKI_APPLAUSE_CONSUMER_POLICY);
    expect(getDpopConsumerPolicy(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID))
      .toBe(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY);
    expect(Object.isFrozen(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY)).toBe(true);
    expect(Object.isFrozen(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY.resources)).toBe(true);
    expect(dpopConsumerPolicySchema.safeParse(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
    ).success).toBe(true);
  });

  it('fixes the shared grant, access-token and replay lifetimes', () => {
    for (const policy of Object.values(DPOP_CONSUMER_POLICIES)) {
      expect(policy.grantTtlSeconds).toBe(DPOP_GRANT_TTL_SECONDS);
      expect(policy.tokenTtlSeconds).toBe(300);
      expect(policy.proofMaxAgeSeconds).toBe(60);
      expect(policy.proofClockSkewSeconds).toBe(5);
      expect(policy.proofReplayTtlSeconds).toBe(DPOP_PROOF_REPLAY_TTL_SECONDS);
      expect(policy.rateLimit).toEqual({ maxRequests: 120, windowSeconds: 60 });
    }
  });

  it('matches exact policy resources without treating dynamic segments as authorization', () => {
    const artifactPath =
      '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';
    expect(matchesDpopConsumerResource(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      'GET',
      artifactPath,
    )).toBe(true);
    expect(matchesDpopConsumerResource(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      'HEAD',
      artifactPath,
    )).toBe(true);
    expect(matchesDpopConsumerResource(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      'POST',
      artifactPath,
    )).toBe(false);
    expect(matchesDpopConsumerResource(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
      'GET',
      `${artifactPath}?pathname=private`,
    )).toBe(false);
    expect(matchesDpopConsumerResource(
      WIKI_APPLAUSE_CONSUMER_POLICY,
      'GET',
      '/api/v1/characters/applause/quota?characterId=52',
    )).toBe(true);
  });

  it.each([
    ['GET', '/workshop/api/registry/packages/pkg/releases/v1/entries/character/preview', true],
    ['HEAD', '/workshop/api/registry/packages/pkg/releases/v1/entries/character/preview', true],
    ['GET', '/workshop/api/registry/opening-directory', true],
    ['HEAD', '/workshop/api/registry/opening-directory', true],
    ['POST', '/workshop/api/registry/opening-directory', false],
    ['GET', '/workshop/api/registry/opening-directory?draftId=private', false],
    ['GET', '/workshop/api/registry/opening-directory/', false],
    ['GET', '/workshop/api/registry/packages/pkg/releases/v1/entries/character/preview?raw=1', false],
    ['POST', '/workshop/api/registry/packages/pkg/releases/v1/entries/character/preview', false],
    ['GET', '/workshop/api/drafts/private/preview', false],
    ['GET', '/workshop/api/admin/users', false],
    ['GET', 'https://daoyuan.invalid/workshop/api/registry/opening-directory', false],
    ['GET', '/workshop/api/registry/other/../opening-directory', false],
  ])('keeps browser and server published-read boundaries aligned: %s %s', (method, path, allowed) => {
    expect(matchesDpopConsumerResource(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, method, path))
      .toBe(allowed);
    expect(isDpopConsumerRequest(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, method, path))
      .toBe(allowed);
    expect(isDpopConsumerRequest(WIKI_APPLAUSE_CONSUMER_POLICY_ID, method, path)).toBe(false);
  });
});
