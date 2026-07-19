import { describe, expect, it } from '@jest/globals';

import * as deleteRoute from '../[packageRecordId]/route';
import * as restoreRoute from '../[packageRecordId]/restore/route';

describe('Workshop moderation Route Handler wiring', () => {
  it.each([
    ['soft delete', deleteRoute.runtime, deleteRoute.dynamic, deleteRoute.DELETE],
    ['restore', restoreRoute.runtime, restoreRoute.dynamic, restoreRoute.POST],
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

  it('does not broaden either mutation surface', () => {
    expect('GET' in deleteRoute).toBe(false);
    expect('POST' in deleteRoute).toBe(false);
    expect('GET' in restoreRoute).toBe(false);
    expect('DELETE' in restoreRoute).toBe(false);
  });
});
