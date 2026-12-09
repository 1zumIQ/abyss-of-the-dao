// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  isAdmissibleDeclaredOrigin,
  resolveTrustedEmbedOrigins,
  runtimeTrustedEmbedOrigins,
} from './embed-origin-policy';

// First-party, local, look-alike and hostile spellings an index or an
// install call may declare: paths, userinfo, ports, case, trailing dots,
// other schemes and text that is not a URL.
const hostArb = fc.constantFrom(
  'daoyuan.mayuworld.com', 'CDN.daoyuan.mayuworld.com', 'preview.mayuworld.com', 'mayuworld.com',
  'mayuworld.com.evil.test', 'evilmayuworld.com', 'daoyuan.mayuworld.com.', 'localhost', '127.0.0.1', '[::1]',
  'daoyuan-pr-1.vercel.app', 'daoyuanx.vercel.app', 'daoyuan.example.com', 'a.daoyuan.example.com', 'example.com',
);
const originArb = fc.oneof(
  fc.record({
    scheme: fc.constantFrom('https', 'http', 'javascript', 'ftp', 'data'),
    userinfo: fc.constantFrom('', 'user@', 'daoyuan.mayuworld.com@'),
    host: hostArb,
    port: fc.constantFrom('', ':443', ':80', ':3000'),
    path: fc.constantFrom('', '/', '/v52?x=1#y'),
    padding: fc.constantFrom('', ' ', '\t\n'),
  }).map(({ scheme, userinfo, host, port, path, padding }) => `${padding}${scheme}://${userinfo}${host}${port}${path}${padding}`),
  fc.string({ maxLength: 12 }),
);

const isCanonicalHttpOrigin = (origin: string) => {
  const url = new URL(origin);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === origin;
};

describe('trusted embed origins', () => {
  it('trust only canonical HTTP origins the runtime or the first-party policy admits', () => {
    fc.assert(
      fc.property(
        fc.record({
          runtimeOrigin: originArb,
          installationOrigin: originArb,
          canonicalOrigin: originArb,
          appOrigin: originArb,
          assetOrigin: fc.option(originArb, { nil: undefined }),
        }),
        (context) => {
          const baseline = runtimeTrustedEmbedOrigins(context.runtimeOrigin);
          const trusted = resolveTrustedEmbedOrigins(context);
          for (const origin of baseline) expect(trusted.has(origin)).toBe(true);
          for (const origin of trusted) {
            expect(isCanonicalHttpOrigin(origin)).toBe(true);
            if (!baseline.has(origin)) expect({ origin, admissible: isAdmissibleDeclaredOrigin(origin) }).toEqual({ origin, admissible: true });
          }
        },
      ),
      { numRuns: 300, seed: 20261236 },
    );
  });
});
