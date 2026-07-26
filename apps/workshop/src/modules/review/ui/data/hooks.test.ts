import { describe, expect, it } from 'vitest';

import { reviewPublicationRefreshInterval } from './hooks';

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
