import { describe, expect, it } from '@jest/globals';

import * as dymodKeyRegistryRoute from '../route';

describe('Workshop public .dymod key registry Route Handler wiring', () => {
  it('stays dynamic on the Node.js runtime', () => {
    expect(dymodKeyRegistryRoute.runtime).toBe('nodejs');
    expect(dymodKeyRegistryRoute.dynamic).toBe('force-dynamic');
    expect(dymodKeyRegistryRoute.GET).toEqual(expect.any(Function));
    expect(dymodKeyRegistryRoute.HEAD).toEqual(expect.any(Function));
    expect(dymodKeyRegistryRoute.OPTIONS).toEqual(expect.any(Function));
  });
});
