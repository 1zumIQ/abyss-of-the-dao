import { describe, expect, it } from 'vitest';
import { isExternalAuthEmbedReturnTo } from './return-path';

describe('external Auth return paths', () => {
  it.each([
    '/embed/v52/characters/example?tab=profile#detail',
    '/workshop',
    '/workshop/drafts/active?tab=assets#entry',
  ])('accepts the canonical external-auth return path %s', (returnTo) => {
    expect(isExternalAuthEmbedReturnTo(returnTo)).toBe(true);
  });

  it.each([
    '/embed',
    '/workshops',
    '/workshop-evil',
    '/workshop/../api/auth/session',
    '/workshop\\settings',
    '//wiki.example/workshop',
    'https://wiki.example/workshop',
  ])('rejects the external-auth return path %s', (returnTo) => {
    expect(isExternalAuthEmbedReturnTo(returnTo)).toBe(false);
  });
});
