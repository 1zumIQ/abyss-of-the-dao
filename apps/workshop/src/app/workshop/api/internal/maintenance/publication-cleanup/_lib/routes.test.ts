import { describe, expect, it } from 'vitest';

import * as cleanupRoute from '../route';

describe('Workshop publication cleanup Route Handler wiring', () => {
  it('keeps the retired endpoint on the dynamic Node runtime', () => {
    expect(cleanupRoute.runtime).toBe('nodejs');
    expect(cleanupRoute.dynamic).toBe('force-dynamic');
    expect(cleanupRoute.GET).toEqual(expect.any(Function));
    expect('maxDuration' in cleanupRoute).toBe(false);
  });

  it('does not expose mutation methods on the internal maintenance route', () => {
    expect('POST' in cleanupRoute).toBe(false);
    expect('PUT' in cleanupRoute).toBe(false);
    expect('DELETE' in cleanupRoute).toBe(false);
  });
});
