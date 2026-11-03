// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  hasBearerSecret,
  readBearerCredential,
  secretsEqual,
} from '@daoyuan/crypto/secret';

const secret = 'b3BlcmF0b3Itc2VjcmV0LXZhbHVl';

function request(authorization?: string): Request {
  return new Request('https://example.test/', {
    headers: authorization === undefined ? {} : { authorization },
  });
}

describe('secret comparison', () => {
  it('matches only the identical secret', () => {
    expect(secretsEqual(secret, secret)).toBe(true);
    expect(secretsEqual(`${secret}x`, secret)).toBe(false);
    expect(secretsEqual('', secret)).toBe(false);
    expect(secretsEqual('道渊', '道渊')).toBe(true);
  });

  it('reads only an exact, bounded Bearer credential', () => {
    expect(readBearerCredential(request(`Bearer ${secret}`))).toBe(secret);
    for (const authorization of [undefined, '', 'Bearer ', `bearer ${secret}`, `Basic ${secret}`]) {
      expect(readBearerCredential(request(authorization))).toBeNull();
    }
    expect(readBearerCredential(request(`Bearer ${'x'.repeat(257)}`))).toBeNull();
    expect(readBearerCredential(request(`Bearer ${'x'.repeat(300)}`), 300)).toHaveLength(300);
  });

  it('accepts a request only when its Bearer credential equals the secret', () => {
    expect(hasBearerSecret(request(`Bearer ${secret}`), secret)).toBe(true);
    for (const authorization of [undefined, `Bearer ${secret} extra`, `Bearer ${'x'.repeat(secret.length)}`]) {
      expect(hasBearerSecret(request(authorization), secret)).toBe(false);
    }
  });
});
