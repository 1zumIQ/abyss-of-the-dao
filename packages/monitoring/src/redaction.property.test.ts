import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { parameterizedQueryMessage, redactUrlQueries } from '@daoyuan/monitoring/redaction';

const secretArb = fc.stringMatching(/^[A-Za-z0-9_-]{12,32}$/u).map((s) => `SIG_${s}`);

describe('Telemetry URL query and Drizzle bound-parameter redaction', () => {
  it('strips every secret query parameter from http(s) URLs while keeping origin/path and idempotence', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('http', 'https'),
        fc.constantFrom('r2.daoyuan.test', 'workshop.daoyuan.mayuworld.com'),
        fc.stringMatching(/^\/[a-z0-9/_-]{1,24}$/u),
        secretArb,
        (scheme, host, path, secret) => {
          const text = `upload failed for ${scheme}://${host}${path}?X-Amz-Signature=${secret}&token=${secret}#frag`;
          const redacted = redactUrlQueries(text);
          expect(redacted).not.toContain(secret);
          expect(redacted).toContain(`${scheme}://${host}${path}?[Redacted]`);
          expect(redactUrlQueries(redacted)).toBe(redacted);
        },
      ),
      { numRuns: 200, seed: 20261235 },
    );
  });

  it('strips Drizzle bound parameter suffixes while retaining the SQL statement', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          'select * from workshop_users where token = $1',
          'insert into audit (secret) values ($1)',
        ),
        secretArb,
        (query, secret) => {
          const err = { query, params: [secret] };
          const message = `Failed query: ${query}\nparams: ${secret}`;
          const sanitized = parameterizedQueryMessage(err, message);
          expect(sanitized).toBe(`Failed query: ${query}`);
          expect(sanitized).not.toContain(secret);
        },
      ),
      { numRuns: 100, seed: 20261236 },
    );
  });
});
