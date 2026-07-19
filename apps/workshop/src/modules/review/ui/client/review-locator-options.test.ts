import { describe, expect, it } from '@jest/globals';

import { createReviewLocatorOptions } from './review-locator-options';

describe('review locator options', () => {
  it('derives dependency and conflict targets only from immutable submission content', () => {
    const content = {
      ordering: {
        worldbookOrder: ['entry-1'],
        regexOrder: [],
        styleOrder: [],
      },
      entries: { 'entry-1': { type: 'worldbook' as const } },
      assets: {},
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { 'dlc:daoyuan.rain': '^2.0.0' },
    };

    expect(createReviewLocatorOptions(content).relations).toEqual({
      dependency: [{ id: 'daoyuan.core', label: 'daoyuan.core · ^5.2.0' }],
      conflict: [{ id: 'dlc:daoyuan.rain', label: 'dlc:daoyuan.rain · ^2.0.0' }],
    });
  });
});
