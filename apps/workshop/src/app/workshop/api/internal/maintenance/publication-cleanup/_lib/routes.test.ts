import { describe, expect, it } from 'vitest';

import * as cleanupRoute from '../route';
import {
  WORKSHOP_PUBLICATION_CLEANUP_ROUTE_MAX_DURATION_SECONDS,
} from './contracts';

describe('Workshop publication cleanup Route Handler wiring', () => {
  it('keeps bounded cleanup on the long-running dynamic Node runtime', () => {
    expect(cleanupRoute.runtime).toBe('nodejs');
    expect(cleanupRoute.dynamic).toBe('force-dynamic');
    expect(cleanupRoute.maxDuration).toBe(300);
    expect(cleanupRoute.maxDuration).toBe(
      WORKSHOP_PUBLICATION_CLEANUP_ROUTE_MAX_DURATION_SECONDS,
    );
    expect(cleanupRoute.GET).toEqual(expect.any(Function));
  });

  it('does not expose mutation methods on the internal maintenance route', () => {
    expect('POST' in cleanupRoute).toBe(false);
    expect('PUT' in cleanupRoute).toBe(false);
    expect('DELETE' in cleanupRoute).toBe(false);
  });
});
