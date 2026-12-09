import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
  DAOYUAN_EMBED_MESSAGE_SOURCE,
  DAOYUAN_EMBED_MESSAGE_VERSION,
  createEmbedErrorMessage,
  createEmbedRouteChangeMessage,
  createEmbedShareMessage,
  decodeDaoyuanEmbedMessage,
  encodeDaoyuanEmbedMessage,
} from './embed-messages';

const ORIGIN = 'https://host.example';

// Pieces from the classes path hardening is about: separators, backslashes,
// C0 and C1 controls, URL-stripped tab and newline, encodings and astral text.
const pathPiece = fc.oneof(
  fc.constantFrom('/', '//', '\\', '/\\', '\t', '\n', '\r', '\u0000', '\u001f', '\u007f', '\u0085', '\u009f'),
  fc.constantFrom('%2F', '%5C', 'evil.example', '@', ':', '?', '#', '.', '..', ' ', ' ', '／', '\u{1F600}'),
  fc.stringMatching(/^[a-z0-9_-]{1,8}$/u),
  fc.string({ unit: 'binary', maxLength: 4 }),
);
const pathArb = fc.oneof(
  { weight: 4, arbitrary: fc.array(pathPiece, { maxLength: 6 }).map((pieces) => pieces.join('')) },
  { weight: 1, arbitrary: fc.array(pathPiece, { maxLength: 6 }).map((pieces) => `/${pieces.join('')}`) },
  // The length bound.
  { weight: 1, arbitrary: fc.integer({ min: 8189, max: 8194 }).map((length) => `/${'a'.repeat(length - 1)}`) },
);

function attempt<T>(build: () => T): T | null {
  try {
    return build();
  } catch {
    return null;
  }
}

/** Decoder acceptance of a route-change path, by envelope version. */
function decodedPath(path: string, version: 'legacy' | 'current'): string | null {
  const data = { source: DAOYUAN_EMBED_MESSAGE_SOURCE, type: 'route-change', payload: { path } };
  const envelope = version === 'legacy'
    ? { version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION, ...data }
    : { schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION, data };
  const message = decodeDaoyuanEmbedMessage(envelope);
  return message?.type === 'route-change' ? message.payload.path : null;
}

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0)!;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
}

describe('embed message paths', () => {
  it('accepts only paths that resolve to the embedding origin and carry no control character', () => {
    fc.assert(
      fc.property(pathArb, (path) => {
        const message = attempt(() => createEmbedRouteChangeMessage(path));
        if (message === null) return;
        // WHATWG URL is the oracle a consumer navigates with.
        expect(new URL(path, `${ORIGIN}/base/`).origin).toBe(ORIGIN);
        expect(path.startsWith('/')).toBe(true);
        expect(hasControlCharacter(path)).toBe(false);
        expect(path.length).toBeLessThanOrEqual(8192);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('builds and decodes, in both envelope versions, exactly the same paths', () => {
    fc.assert(
      fc.property(pathArb, (path) => {
        const built = attempt(() => createEmbedRouteChangeMessage(path))?.payload.path ?? null;
        const shared = attempt(() => createEmbedShareMessage(path))?.payload?.path ?? null;
        const reported = attempt(() => createEmbedErrorMessage('failed', path))?.payload.path ?? null;
        const current = decodedPath(path, 'current');
        const legacy = decodedPath(path, 'legacy');

        expect(current).toBe(built);
        expect(legacy).toBe(built);
        // The optional-path builders treat an empty path as no path.
        const optional = path === '' ? null : built;
        expect(shared).toBe(optional);
        expect(reported).toBe(optional);
        if (built !== null) {
          expect(decodeDaoyuanEmbedMessage(encodeDaoyuanEmbedMessage(createEmbedRouteChangeMessage(path))))
            .toEqual(createEmbedRouteChangeMessage(path));
        }
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });
});
