import { describe, expect, it } from 'vitest';
import { probeEmbedCookie } from './cookie-probe';

describe('embed Cookie probe', () => {
  it('issues independent identity-free challenges', () => {
    const first = probeEmbedCookie({ operation: 'issue' }, undefined);
    const second = probeEmbedCookie({ operation: 'issue' }, undefined);

    expect(first).toEqual({ operation: 'issued', challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/u) });
    expect(second).not.toEqual(first);
  });

  it.each([
    ['matching', 'a'.repeat(43), 'available'],
    ['missing', undefined, 'unavailable'],
    ['different', 'b'.repeat(43), 'unavailable'],
    ['shorter', 'a'.repeat(42), 'unavailable'],
  ] as const)('confirms a %s Cookie', (_description, cookie, cookieRoundTrip) => {
    expect(probeEmbedCookie({ operation: 'confirm', challenge: 'a'.repeat(43) }, cookie)).toEqual({
      operation: 'confirmed', cookieRoundTrip,
    });
  });
});
