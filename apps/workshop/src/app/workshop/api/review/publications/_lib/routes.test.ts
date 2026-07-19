import { describe, expect, it } from '@jest/globals';

import * as retryRoute from '../[releasePublicationId]/attempts/route';
import * as statusRoute from '../[releasePublicationId]/route';

describe('Workshop publication review Route Handler wiring', () => {
  it.each([
    ['status', statusRoute.runtime, statusRoute.dynamic, statusRoute.GET],
    ['retry', retryRoute.runtime, retryRoute.dynamic, retryRoute.POST],
  ] as const)('keeps %s on the dynamic Node runtime', (
    _name,
    runtime,
    dynamic,
    handler,
  ) => {
    expect(runtime).toBe('nodejs');
    expect(dynamic).toBe('force-dynamic');
    expect(handler).toEqual(expect.any(Function));
  });

  it('does not broaden the read or mutation method surfaces', () => {
    expect('POST' in statusRoute).toBe(false);
    expect('DELETE' in statusRoute).toBe(false);
    expect('GET' in retryRoute).toBe(false);
    expect('DELETE' in retryRoute).toBe(false);
  });
});
