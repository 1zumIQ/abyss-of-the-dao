import { describe, expect, it } from '@jest/globals';

import * as cleanupRoute from '../route';

describe('Workshop publication cleanup Route Handler wiring', () => {
  it('keeps bounded cleanup on the long-running dynamic Node runtime', () => {
    expect(cleanupRoute.runtime).toBe('nodejs');
    expect(cleanupRoute.dynamic).toBe('force-dynamic');
    expect(cleanupRoute.maxDuration).toBe(300);
    expect(cleanupRoute.GET).toEqual(expect.any(Function));
  });

  it('does not expose mutation methods on the internal maintenance route', () => {
    expect('POST' in cleanupRoute).toBe(false);
    expect('PUT' in cleanupRoute).toBe(false);
    expect('DELETE' in cleanupRoute).toBe(false);
  });
});
