import { switchFlag } from '@daoyuan/cli/operation';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { parseFlags, renderCommandLine } from './flags';

const input = z.strictObject({
  target: z.enum(['preview', 'production']),
  publisherId: z.string().min(1).optional(),
  note: z.string().optional(),
  versions: z.array(z.string()).optional(),
  apply: switchFlag('Write changes'),
  check: switchFlag('Fail on drift'),
});
const contract = { id: 'x', summary: '', input, mutating: true, runsIn: { kind: 'cli' } as const, timeoutMs: 1 };
const path = ['db', 'grant-role'] as const;

/**
 * POSIX shell word splitting for what a pasted command line can contain:
 * blanks, single quotes and backslash escapes outside quotes. The oracle for
 * "the operator pastes the rendered line into a shell".
 */
function shellWords(line: string): string[] {
  const words: string[] = [];
  let word: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (character === ' ' || character === '\t' || character === '\n') {
      if (word !== null) words.push(word);
      word = null;
    } else if (character === "'") {
      const end = line.indexOf("'", index + 1);
      if (end === -1) throw new Error('Unterminated single quote');
      word = (word ?? '') + line.slice(index + 1, end);
      index = end;
    } else if (character === '\\') {
      index += 1;
      word = (word ?? '') + (line[index] ?? '');
    } else {
      word = (word ?? '') + character;
    }
  }
  if (word !== null) words.push(word);
  return words;
}

// Values an operator can type: blanks, quotes, separators, flag-like and Unicode text.
const valueArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 12, unit: 'grapheme' }),
  fc.constantFrom('--x', '--', '-', '-n', "o'brien x", 'a=b', ' ', '\\', '"', '$HOME', '\n', '--publisher-id'),
  fc.tuple(fc.constantFrom('--', '-', "'", ' '), fc.string({ maxLength: 6 })).map(([head, tail]) => head + tail),
);

type Occurrence = Readonly<{ flag: string; value?: string; equals: boolean }>;

const targetArb: fc.Arbitrary<Occurrence> = fc.record({
  flag: fc.constant('--target'), value: fc.constantFrom('preview', 'production'), equals: fc.boolean(),
});

const occurrenceArb: fc.Arbitrary<Occurrence> = fc.oneof(
  fc.record({ flag: fc.constantFrom('--publisher-id', '--note'), value: valueArb, equals: fc.boolean() }),
  fc.record({
    flag: fc.constant('--versions'),
    value: fc.array(fc.oneof(valueArb, fc.constant('')), { maxLength: 3 }).map((items) => items.join(',')),
    equals: fc.boolean(),
  }),
  fc.record({ flag: fc.constantFrom('--apply', '--check'), equals: fc.constant(false) }),
);

function tokens(occurrences: readonly Occurrence[]): string[] {
  return occurrences.flatMap(({ flag, value, equals }) => (
    value === undefined ? [flag] : equals ? [`${flag}=${value}`] : [flag, value]
  ));
}

describe('ops CLI flag parsing and rendering', () => {
  it('renders every accepted input as a shell line that parses back to the same input', () => {
    let accepted = 0;
    fc.assert(
      fc.property(targetArb, fc.array(occurrenceArb, { maxLength: 6 }), fc.nat(), (target, others, at) => {
        const index = at % (others.length + 1);
        const occurrences = [...others.slice(0, index), target, ...others.slice(index)];
        const parsed = parseFlags(tokens(occurrences), input);
        accepted += parsed.ok ? 1 : 0;
        if (!parsed.ok) return;
        const words = shellWords(renderCommandLine(path, contract, parsed.input));
        expect(words.slice(0, 3)).toEqual(['daoyuan', ...path]);
        expect(parseFlags(words.slice(3), input)).toEqual(parsed);
      }),
      { numRuns: 300, seed: 20261208 },
    );
    // Most generated command lines must be accepted, or the round trip is vacuous.
    expect(accepted).toBeGreaterThan(100);
  });

  it('accepts a value flag only once and a switch any number of times', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('--publisher-id', '--note'),
        fc.array(fc.stringMatching(/^[a-z0-9]{1,6}$/u), { minLength: 2, maxLength: 4 }),
        fc.integer({ min: 1, max: 4 }),
        (flag, values, switches) => {
          const repeated = parseFlags(['--target', 'preview', ...values.flatMap((value) => [flag, value])], input);
          expect(repeated).toEqual({
            ok: false,
            issues: values.slice(1).map(() => ({ flag, message: 'Repeated flag' })),
          });
          const switched = parseFlags(['--target', 'preview', ...Array.from({ length: switches }, () => '--apply')], input);
          expect(switched).toEqual({ ok: true, input: { target: 'preview', apply: true } });
        },
      ),
      { numRuns: 100, seed: 20261209 },
    );
  });

  it('never accepts a list flag that names no value', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4 }), fc.boolean(), (commas, equals) => {
        const value = ','.repeat(commas);
        const flagTokens = equals ? [`--versions=${value}`] : ['--versions', value];
        expect(parseFlags(['--target', 'preview', ...flagTokens], input))
          .toMatchObject({ ok: false, issues: [{ flag: '--versions', message: 'Missing value' }] });
      }),
      { numRuns: 30, seed: 20261210 },
    );
  });
});
