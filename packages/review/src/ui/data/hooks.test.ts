import { describe, expect, it } from 'vitest';

import {
  reviewPublicationOperationsRefreshInterval,
  reviewPublicationRefreshInterval,
} from './hooks';

describe('review publication polling', () => {
  it.each(['pending', 'running'] as const)(
    'polls the %s machine state every five seconds',
    (status) => {
      expect(reviewPublicationRefreshInterval(status)).toBe(5_000);
    },
  );

  it.each(['failed', 'succeeded', undefined] as const)(
    'stops for the terminal or absent %s state',
    (status) => {
      expect(reviewPublicationRefreshInterval(status)).toBe(0);
    },
  );
});

describe('review publication operations polling', () => {
  it('polls while any operation is active', () => {
    expect(reviewPublicationOperationsRefreshInterval({
      items: [{ operation: { status: 'failed' } }, { operation: { status: 'running' } }],
    })).toBe(5_000);
  });

  it('stops when the list only contains failed operations', () => {
    expect(reviewPublicationOperationsRefreshInterval({
      items: [{ operation: { status: 'failed' } }],
    })).toBe(0);
  });
});
