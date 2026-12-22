import { describe, expect, it } from 'vitest';

import { requestFailureOutcome } from '@daoyuan/monitoring/request-failure';

describe('request failure outcome', () => {
  it('counts a write as rejected only when an error status below 500 says so', () => {
    expect(requestFailureOutcome('http-status', 409)).toBe('rejected');
    expect(requestFailureOutcome('http-status', 503)).toBe('unknown');
    expect(requestFailureOutcome('request-failed', null)).toBe('unknown');
    // A success the browser cannot read may still have written.
    expect(requestFailureOutcome('response-incompatible', 200)).toBe('unknown');
  });
});
