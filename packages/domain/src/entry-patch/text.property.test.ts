import fc from 'fast-check';
import { expect, it } from 'vitest';
import { generateWorkshopEntryEdits } from './generate';
import { rebaseTextEdits } from './rebase';
import { applyTextEdits, readTextEdits } from './text';

const entry = (content: string) => ({ worldbook: { content } });
const generated = (before: string, after: string) =>
  generateWorkshopEntryEdits(entry(before), entry(after), '1.0.0').textPatch!.diff;

function replay(base: string, current: string, diff: string) {
  const edits = readTextEdits(base, diff)!;
  const result = rebaseTextEdits(base, current, edits, { upstream: new Map(), original: () => entry(base) });
  if (!Array.isArray(result)) throw new Error('Expected a clean merge');
  return applyTextEdits(current, result);
}

it('round-trips mixed line endings, whitespace and Unicode through a generated diff', () => {
  const body = fc.array(fc.constantFrom('a', '雪', '🌙', ' ', '\t', '\n', '\r\n', '+', '-'), { maxLength: 30 })
    .map(parts => parts.join(''));
  fc.assert(fc.property(body, body, (before, after) => {
    fc.pre(before !== after);
    const edits = readTextEdits(before, generated(before, after))!;
    expect(applyTextEdits(before, edits)).toBe(after);
  }), { seed: 1281, numRuns: 300 });
});

it('subtracts shared deletions without losing independent lines from either side', () => {
  const action = fc.constantFrom('keep', 'owner', 'author', 'both');
  fc.assert(fc.property(fc.array(action, { minLength: 2, maxLength: 25 }), actions => {
    fc.pre(actions.includes('author') && actions.includes('owner'));
    const lines = actions.map((_, i) => i + '\n');
    const before = lines.join('');
    const retained = (side: string) => lines.filter((_, i) => actions[i] !== side && actions[i] !== 'both').join('');
    expect(replay(before, retained('owner'), generated(before, retained('author'))))
      .toBe(lines.filter((_, i) => actions[i] === 'keep').join(''));
  }), { seed: 1281, numRuns: 300 });
});

it('does not repeat an adopted append even when the last unterminated line repeats', () => {
  const line = fc.array(fc.constantFrom('A', '雪', '🌙', ' '), { minLength: 1, maxLength: 10 }).map(chars => chars.join(''));
  fc.assert(fc.property(line, fc.constantFrom('\n', '\r\n'), fc.integer({ min: 1, max: 10 }), (last, lf, count) => {
    const before = 'Intro\n' + last;
    const after = before + (lf + last).repeat(count);
    // The signed hunk appends after the last line. A diff of the same bodies
    // can instead insert before it, leaving two disjoint spans.
    const marker = '\\ No newline at end of file\n';
    const diff = `@@ -2 +2,${count + 1} @@\n-${last}\n${marker}` + ('+' + last + lf).repeat(count) + '+' + last + '\n' + marker;
    for (const current of [after, 'Preface\n' + after]) {
      expect(replay(before, current, diff)).toBe(current);
    }
  }), { seed: 1281, numRuns: 100 });
});
