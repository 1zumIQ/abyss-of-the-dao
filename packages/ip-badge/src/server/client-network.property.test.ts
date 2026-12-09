import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { describeClientNetworkFailure, resolveClientNetwork } from './client-network';

const CF_RAY = '0123456789abcdef-NRT';

function requestWith(headers: Readonly<Record<string, string>>): Request {
  return new Request('https://check-ip.mayuworld.com/', { headers });
}

const octetsArb = fc.tuple(...Array.from({ length: 4 }, () => fc.integer({ min: 0, max: 255 })));
const ipv4Arb = octetsArb.map((octets) => octets.join('.'));
/** Full eight-group IPv6 text, often with zero runs, never IPv4-mapped. */
const ipv6Arb = fc.array(fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 0xffff })), { minLength: 8, maxLength: 8 })
  .filter((groups) => !(groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff))
  .map((groups) => groups.map((group) => group.toString(16)).join(':'));
/** The WHATWG URL parser's canonical IPv6 text, an oracle independent of ipaddr.js. */
const canonicalIpv6 = (text: string) => new URL(`http://[${text}]/`).hostname.slice(1, -1);

/** Header text a client or proxy could send: printable ASCII and tabs. */
const headerTextArb = fc.stringMatching(/^[\t\x20-\x7e]{0,40}$/u);
const countryArb = fc.oneof(headerTextArb, fc.constantFrom('sg', ' SG ', 'XX', 'xx', 'CN', 'S1', 'SGP', ''));

describe('resolveClientNetwork', () => {
  it('reads a Cloudflare client address in canonical form, an IPv4-mapped one as IPv4, preferring the IPv6 header', () => {
    fc.assert(
      fc.property(ipv4Arb, ipv6Arb, fc.boolean(), fc.constantFrom('', ' ', '\t'), (ipv4, ipv6, withIpv6, padding) => {
        const mapped = resolveClientNetwork(requestWith({ 'cf-ray': CF_RAY, 'cf-connecting-ip': `${padding}::ffff:${ipv4}${padding}` }));
        expect(mapped?.ip).toBe(ipv4);

        const network = resolveClientNetwork(requestWith({
          'cf-ray': CF_RAY,
          'cf-connecting-ip': ipv4,
          ...(withIpv6 ? { 'cf-connecting-ipv6': `${padding}${ipv6.toUpperCase()}` } : {}),
        }));
        expect(network?.ip).toBe(withIpv6 ? canonicalIpv6(ipv6) : ipv4);
      }),
      { numRuns: 200, seed: 20261228 },
    );
  });

  it('ignores Cloudflare headers on a request that did not come through Cloudflare', () => {
    fc.assert(
      fc.property(ipv4Arb, ipv4Arb, fc.option(ipv4Arb, { nil: undefined }), countryArb, (spoofed, spoofedV6, realIp, country) => {
        const network = resolveClientNetwork(requestWith({
          'cf-connecting-ip': spoofed,
          'cf-connecting-ipv6': `::ffff:${spoofedV6}`,
          'cf-ipcountry': country,
          ...(realIp === undefined ? {} : { 'x-real-ip': realIp }),
        }));
        expect(network?.ip).toBe(realIp);
        expect(network?.countryCode).toBeUndefined();
      }),
      { numRuns: 200, seed: 20261229 },
    );
  });

  it('reports a country only as two letters other than XX, for any country header', () => {
    fc.assert(
      fc.property(ipv4Arb, countryArb, fc.boolean(), (ip, country, cloudflare) => {
        const network = resolveClientNetwork(requestWith(cloudflare
          ? { 'cf-ray': CF_RAY, 'cf-connecting-ip': ip, 'cf-ipcountry': country }
          : { 'x-real-ip': ip, 'x-vercel-ip-country': country }));
        const expected = country.trim().toUpperCase();
        expect(network?.countryCode).toBe(/^[A-Z]{2}$/u.test(expected) && expected !== 'XX' ? expected : undefined);
      }),
      { numRuns: 300, seed: 20261230 },
    );
  });
});

describe('describeClientNetworkFailure', () => {
  it('names every consulted source as missing or invalid and copies no rejected value, whenever no address resolves', () => {
    const secretArb = fc.stringMatching(/^[A-Za-z0-9]{8,16}$/u).map((token) => `S3cret${token}`);
    const sourceArb = (secret: string) => fc.option(fc.oneof(
      fc.constantFrom('', ' ', `${secret}`, `999.1.1.${secret}`, `::ffff:${secret}`),
      headerTextArb.map((text) => `${text}${secret}`),
    ), { nil: undefined });
    fc.assert(
      fc.property(
        secretArb.chain((secret) => fc.tuple(
          fc.constant(secret),
          fc.boolean(),
          sourceArb(secret),
          sourceArb(secret),
          sourceArb(secret),
        )),
        ([secret, cloudflare, ipv6, ipv4, realIp]) => {
          const headers: Record<string, string> = {
            ...(cloudflare ? { 'cf-ray': CF_RAY } : {}),
            ...(ipv6 === undefined ? {} : { 'cf-connecting-ipv6': ipv6 }),
            ...(ipv4 === undefined ? {} : { 'cf-connecting-ip': ipv4 }),
            ...(realIp === undefined ? {} : { 'x-real-ip': realIp }),
          };
          const request = requestWith(headers);
          expect(resolveClientNetwork(request)).toBeUndefined();

          const failure = describeClientNetworkFailure(request);
          const consulted = cloudflare ? ['cf-connecting-ipv6', 'cf-connecting-ip', 'x-real-ip'] : ['x-real-ip'];
          expect(failure.provider).toBe(cloudflare ? 'cloudflare' : 'other');
          expect(Object.keys(failure.sources).sort()).toEqual([...consulted].sort());
          for (const name of consulted) {
            const sent = request.headers.get(name);
            expect(failure.sources[name]).toBe(sent === null || sent.trim() === '' ? 'missing' : 'invalid');
          }
          expect(JSON.stringify(failure)).not.toContain(secret);
        },
      ),
      { numRuns: 200, seed: 20261231 },
    );
  });
});
