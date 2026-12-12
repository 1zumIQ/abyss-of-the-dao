import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { formatCliFailure, redactCliText } from './failure';

// Distinctive secrets: never produced by the surrounding text generators below.
const secretArb = fc.stringMatching(/^[A-Za-z0-9._~+/=-]{8,24}$/u).map((value) => `zq9${value}`);
const schemeArb = fc.constantFrom('bearer', 'Bearer', 'BEARER', 'bEaReR');
const blankArb = fc.constantFrom(' ', '  ', '\t', ' \t ');
// Text around a credential: anything without the secret marker, ending and starting at a word boundary.
const contextArb = fc.string({ maxLength: 16, unit: 'grapheme' }).filter((text) => !text.includes('zq9'));
const leadArb = fc.tuple(contextArb, fc.constantFrom(' ', '\n', ': ', '"', '(')).map(([text, end]) => text + end);
const trailArb = fc.tuple(fc.constantFrom('', ' ', '\n', '"', ';', ')'), contextArb).map(([start, text]) => (
  start === '' ? '' : start + text
));
const secretNameArb = fc.tuple(
  fc.stringMatching(/^[A-Z0-9_]{0,8}$/u),
  fc.constantFrom('TOKEN', 'SECRET', 'PASSWORD', 'API_KEY', 'PRIVATE_KEY'),
  fc.stringMatching(/^[A-Z0-9_]{0,8}$/u),
).map((parts) => parts.join(''));

/** One credential inside operator text, the way command output echoes it. */
const credentialTextArb = fc.oneof(
  fc.record({ lead: leadArb, scheme: schemeArb, blank: blankArb, secret: secretArb, trail: trailArb })
    .map(({ lead, scheme, blank, secret, trail }) => ({ text: `${lead}${scheme}${blank}${secret}${trail}`, secret })),
  fc.record({ lead: leadArb, name: secretNameArb, secret: secretArb, trail: trailArb })
    .map(({ lead, name, secret, trail }) => ({ text: `${lead}${name}=${secret}${trail}`, secret })),
  fc.record({ lead: leadArb, path: fc.stringMatching(/^\/[a-z0-9/]{0,12}$/u), secret: secretArb, trail: trailArb })
    .map(({ lead, path, secret, trail }) => ({ text: `${lead}https://api.example.test${path}?token=${secret}${trail}`, secret })),
);

type ErrorShape =
  | Readonly<{ kind: 'error'; text: number; cause?: ErrorShape }>
  | Readonly<{ kind: 'aggregate'; text: number; children: readonly ErrorShape[]; cause?: ErrorShape }>
  | Readonly<{ kind: 'string'; text: number }>
  | Readonly<{ kind: 'other' }>;

const errorShapeArb = fc.letrec<{ node: ErrorShape }>((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.record({ kind: fc.constant('other' as const) }),
    fc.record({ kind: fc.constant('string' as const), text: fc.nat() }),
    fc.record({ kind: fc.constant('error' as const), text: fc.nat(), cause: tie('node') }, { requiredKeys: ['kind', 'text'] }),
    fc.record({
      kind: fc.constant('aggregate' as const),
      text: fc.nat(),
      children: fc.array(tie('node'), { maxLength: 14 }),
      cause: tie('node'),
    }, { requiredKeys: ['kind', 'text', 'children'] }),
  ),
})).node;

/** Builds the error graph; `cycles` points causes back at earlier errors. */
function build(shape: ErrorShape, texts: readonly string[], cycles: readonly number[]): unknown {
  const built: Error[] = [];
  const make = (node: ErrorShape): unknown => {
    if (node.kind === 'other') return 42;
    const text = texts[node.text % texts.length]!;
    if (node.kind === 'string') return text;
    const error = node.kind === 'aggregate'
      ? new AggregateError(node.children.map(make), text)
      : new Error(text);
    built.push(error);
    if (node.cause !== undefined) error.cause = make(node.cause);
    return error;
  };
  const root = make(shape);
  cycles.forEach((target, index) => {
    const from = built[index % Math.max(built.length, 1)];
    if (from !== undefined && from.cause === undefined) from.cause = built[target % built.length];
  });
  return root;
}

describe('CLI failure text redaction', () => {
  it('removes bearer tokens in any scheme case, secret assignments and URL queries', () => {
    fc.assert(
      fc.property(credentialTextArb, ({ text, secret }) => {
        const redacted = redactCliText(text);
        expect(redacted).not.toContain(secret);
        expect(redactCliText(redacted)).toBe(redacted);
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });

  it('formats any error graph, cycles included, without a secret from any message', () => {
    fc.assert(
      fc.property(
        errorShapeArb,
        fc.array(credentialTextArb, { minLength: 1, maxLength: 4 }),
        fc.array(fc.nat(), { maxLength: 3 }),
        (shape, credentials, cycles) => {
          const error = build(shape, credentials.map(({ text }) => text), cycles);
          const output = formatCliFailure(error, 'command failed');
          for (const { secret } of credentials) expect(output).not.toContain(secret);
        },
      ),
      { numRuns: 200, seed: 20261212 },
    );
  });
});
