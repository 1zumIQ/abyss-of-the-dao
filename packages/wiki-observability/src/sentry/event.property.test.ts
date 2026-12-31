import type { ErrorEvent } from '@sentry/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { sanitizeWikiSentryEvent } from './event';

/** Where a Wiki record's identity fields live in an event's `wiki` context. */
const WIKI_FIELDS = ['failureId', 'operation', 'phase', 'rayId', 'renderDigest'] as const;

const tagsArb = fc.dictionary(
  fc.oneof(fc.constantFrom('wiki.failure_id', 'wiki.operation', 'wiki.stage', 'daoyuan.app'), fc.string({ maxLength: 12 })),
  fc.string({ maxLength: 40 }),
  { maxKeys: 6 },
);

const eventArb: fc.Arbitrary<ErrorEvent> = fc.record({
  type: fc.constant(undefined),
  message: fc.option(fc.string(), { nil: undefined }),
  fingerprint: fc.option(fc.array(fc.string({ maxLength: 12 }), { maxLength: 3 }), { nil: undefined }),
  tags: fc.option(tagsArb, { nil: undefined }),
  exception: fc.option(fc.record({
    values: fc.array(fc.record({
      type: fc.string({ maxLength: 12 }),
      value: fc.oneof(fc.string(), fc.constantFrom('Network connection lost.', 'The render was aborted by the server without a reason.')),
    }), { maxLength: 2 }),
  }), { nil: undefined }),
  contexts: fc.option(fc.record({ wiki: fc.anything() }, { requiredKeys: [] }), { nil: undefined }),
}, { requiredKeys: ['type'] }) as fc.Arbitrary<ErrorEvent>;

describe('sanitizeWikiSentryEvent', () => {
  it('never throws and always marks the event as the Wiki\'s, keeping the caller\'s other tags', () => {
    fc.assert(
      fc.property(eventArb, (event) => {
        const sanitized = sanitizeWikiSentryEvent(event, {})!;
        expect(sanitized.tags?.['daoyuan.app']).toBe('wiki');
        for (const [key, value] of Object.entries(event.tags ?? {})) {
          if (!key.startsWith('daoyuan.')) expect(sanitized.tags?.[key]).toBe(value);
        }
      }),
      { numRuns: 300, seed: 20261222 },
    );
  });

  it('never carries a URL query secret from the error text or the Wiki context, tags included', () => {
    const secretArb = fc.stringMatching(/^[A-Za-z0-9]{12,24}$/u).map((token) => `S3cret${token}`);
    const urlArb = (secret: string) => fc.constantFrom(
      `https://wiki.example/v54/characters?code=${secret}`,
      `https://wiki.example/callback?state=1&code=${secret}#top`,
      `http://127.0.0.1:8787/?token=${secret}`,
    );
    fc.assert(
      fc.property(
        secretArb.chain((secret) => fc.tuple(
          fc.constant(secret),
          urlArb(secret),
          fc.constantFrom(...WIKI_FIELDS, 'details.requestId', 'message', 'exception'),
          fc.dictionary(fc.constantFrom(...WIKI_FIELDS), fc.string({ maxLength: 20 })),
        )),
        ([secret, url, field, wiki]) => {
          const context: Record<string, unknown> = { ...wiki };
          const event: ErrorEvent = { type: undefined, contexts: { wiki: context } };
          if (field === 'message') event.message = `fetch ${url} failed`;
          else if (field === 'exception') event.exception = { values: [{ type: 'Error', value: `GET ${url}` }] };
          else if (field === 'details.requestId') context.details = { requestId: url };
          else context[field] = url;

          expect(JSON.stringify(sanitizeWikiSentryEvent(event, {}))).not.toContain(secret);
        },
      ),
      { numRuns: 200, seed: 20261223 },
    );
  });
});
