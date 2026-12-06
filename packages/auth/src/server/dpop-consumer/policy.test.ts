import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  isDpopConsumerRequest,
} from '@daoyuan/auth/contracts';
import {
  DPOP_CONSUMER_POLICIES,
  WIKI_APPLAUSE_CONSUMER_POLICY,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
  dpopConsumerPolicySchema,
  getDpopConsumerPolicy,
  matchesDpopConsumerResource,
} from './policy';

describe('shared DPoP consumer policies', () => {
  it('owns one valid definition for each registered consumer', () => {
    expect(Object.keys(DPOP_CONSUMER_POLICIES).sort()).toEqual([
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    ]);
    expect(getDpopConsumerPolicy(WIKI_APPLAUSE_CONSUMER_POLICY_ID))
      .toBe(WIKI_APPLAUSE_CONSUMER_POLICY);
    expect(getDpopConsumerPolicy(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID))
      .toBe(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY);
    expect(dpopConsumerPolicySchema.safeParse(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY,
    ).success).toBe(true);
  });

  const artifactPath = '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';

  it.each([
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'GET', artifactPath, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'HEAD', artifactPath, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'POST', artifactPath, false],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY, 'GET', `${artifactPath}?pathname=private`, false],
    [WIKI_APPLAUSE_CONSUMER_POLICY, 'GET', '/api/v1/characters/applause/quota?characterId=52', true],
  ])('matches exact policy resources without treating dynamic segments as authorization: %#', (policy, method, path, allowed) => {
    expect(matchesDpopConsumerResource(policy, method, path)).toBe(allowed);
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
