import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { testTextBody as body, testTextBaseHash, createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  evaluateWorkshopEntryPatch,
  generateWorkshopEntryEdits,
  createWorkshopEntryPatchMerger,
  type WorkshopEntryEdits,
} from './index';

const textPatch = {
  baseVersion: '5.6.0',
  baseHash: testTextBaseHash,
  diff: '@@ -1,3 +1,3 @@\n Ascension\n-Survive three trials.\n+Survive nine trials.\n Gain five years of life.\n',
};
const entity = (content: string) => ({
  displayName: 'Snow', worldbook: { ...createDymodTestWorldbook(), content }, images: [],
});
const original = entity(body);
const target = {
  original,
  identityPointers: workshopEntryIdentityPointers('worldbook'),
  contentSchema: workshopPatchedEntryContentSchema('worldbook', 'published'),
};
const edited = body.replace('three', 'nine');
const lines = (content: string) => generateWorkshopEntryEdits(original, entity(content), '5.6.0');
function merge(...providers: WorkshopEntryEdits[]) {
  return createWorkshopEntryPatchMerger(target)(providers.map((edits, index) => ({
    ...edits, packageId: 'mod' + index, version: '1.0.0', entryId: 'edit', loadOrder: index,
  })).reverse());
}

describe('exact body text patches', () => {
  it('combines a parent edit preserving the body with the signed diff, rejecting a second body edit', () => {
    const replace = (content: string) => evaluateWorkshopEntryPatch({
      ...target, textPatch, authoringVersion: '5.6.0',
      patch: [{ op: 'replace', path: '/worldbook', value: { ...original.worldbook, enabled: false, content } }],
    });
    expect(replace(body)).toMatchObject({ ok: true, content: { worldbook: { enabled: false, content: edited } } });
    expect(replace(edited)).toMatchObject({ ok: false, failure: { reason: 'text-body-changed' } });
  });

  it('replays separated hunks across unchanged context', () => {
    const middle = '\n' + 'B\n'.repeat(12);
    const base = entity('A' + middle + 'C');
    const after = entity('a' + middle + 'c');
    const edits = generateWorkshopEntryEdits(base, after, '5.6.0');
    expect(evaluateWorkshopEntryPatch({ ...target, original: base, ...edits }))
      .toMatchObject({ ok: true, content: after });
  });

  it.each([
    '@@ -1 +1 @@\n-Survive three trials.\n+Wrong location\n',
    '@@ -1 +1 @@\n-Ascension\n+Changed\n@@ -3 +3 @@\n-Missing\n+Partial\n',
    '@@ -1 +2 @@\n-Ascension\n+Wrong output offset\n',
    '@@ -1,2 +1 @@\n-Ascension\n+Truncated\n',
    '--- before\n+++ after\n' + textPatch.diff,
    '@@ -1 +1 @@\n-Ascension\n+Partial\n\\ No newline at end of file\n',
    '@@ -1 +1 @@\n-Ascension\n+Partial\n@@ -1 +1 @@\n-Ascension\n+Overlapping\n',
  ])('rejects an invalid hunk without applying a prefix (%#)', diff => {
    expect(merge({ textPatch: { ...textPatch, diff } })).toMatchObject({ status: 'invalid-patch' });
  });

  it('merges adjacent edits despite overlapping context and deduplicates pure appends in load order', () => {
    const next = edited.replace('five', 'ten');
    expect(merge({ textPatch }, lines(body.replace('five', 'ten')), lines(body + 'A\n'), lines(body + 'B\n'), lines(body + 'A\n')))
      .toMatchObject({ status: 'merged', content: entity(next + 'A\nB\n') });
  });

  it.each(['x', 'y'])('keeps consecutive insertions by one author before merging another edit (%s)', second => {
    const diff = '@@ -1,0 +2 @@\n+x\n@@ -1,0 +3 @@\n+' + second + '\n';
    expect(merge({ textPatch: { ...textPatch, diff } }, lines(edited)))
      .toMatchObject({ status: 'merged', content: entity(edited.replace('Ascension\n', 'Ascension\nx\n' + second + '\n')) });
  });

  it('checks each declared hash against the shared original', () => {
    const stale = { ...textPatch, baseHash: 'sha256:' + '0'.repeat(64) };
    expect(merge({ textPatch }, { textPatch: stale })).toMatchObject({
      status: 'invalid-patch',
      failures: [{ declaration: { packageId: 'mod1' }, failure: { reason: 'text-base-mismatch' } }],
    });
  });

  it.each(['a\rb', 'e\u0301'])('rejects invalid patched body text %j', content => {
    expect(evaluateWorkshopEntryPatch({ ...target, ...lines(content) }))
      .toMatchObject({ ok: false, failure: { reason: 'content-invalid' } });
  });

  it.each([
    ['LF', 'a\nb\n', true],
    ['CRLF', 'a\r\nb\r\n', true],
    ['mixed LF and CRLF', 'a\nb\r\nc', true],
    ['a leading lone CR', '\ra\n', false],
    ['a trailing lone CR', 'a\n\r', false],
    ['a lone CR after a CRLF', 'a\r\n\rb', false],
    ['a lone CR before a CRLF', 'a\r\r\nb', false],
  ])('keeps patched body line endings byte for byte: %s', (_case, content, valid) => {
    const parsed = target.contentSchema.safeParse(entity(content));
    expect(parsed.success).toBe(valid);
    if (parsed.success) expect(parsed.data).toMatchObject({ worldbook: { content } });
  });

  describe('an unchanged long body', () => {
    const long = '界'.repeat(16 * 1024) + '\n';
    const keyword = (index: number) => ({ patch: [{ op: 'add', path: '/worldbook/keys/-', value: 'k' + index }] }) as const;
    function normalizations(original: string, providers: readonly WorkshopEntryEdits[]) {
      const normalize = vi.spyOn(String.prototype, 'normalize');
      try {
        const result = createWorkshopEntryPatchMerger({ ...target, original: entity(original) })(providers.map((edits, index) => ({
          ...edits, packageId: 'mod' + index, version: '1.0.0', entryId: 'edit', loadOrder: index,
        })));
        return { result, count: normalize.mock.calls.filter(([form]) => form === 'NFC').length };
      } finally {
        normalize.mockRestore();
      }
    }

    it('is normalized once however many providers change only other fields', () => {
      for (const providers of [1, 8, 32]) {
        const { result, count } = normalizations(long, Array.from({ length: providers }, (_, index) => keyword(index)));
        expect(result).toMatchObject({ status: 'merged', content: { worldbook: { content: long } } });
        expect(count).toBe(1);
      }
    });

    it('checks each changed body on its own', () => {
      const edited = generateWorkshopEntryEdits(entity(long), entity(long + 'A\n'), '5.6.0');
      const { result, count } = normalizations(long, [keyword(0), edited, keyword(1)]);
      expect(result).toMatchObject({ status: 'merged', content: { worldbook: { content: long + 'A\n', keys: ['k0', 'k1'] } } });
      expect(count).toBe(2);
      const invalid = generateWorkshopEntryEdits(entity(long), entity(long + 'e\u0301\n'), '5.6.0');
      expect(normalizations(long, [keyword(0), invalid, keyword(1)]).result).toMatchObject({
        status: 'invalid-patch', failures: [{ failure: { reason: 'content-invalid' } }],
      });
    });
  });

  it('deduplicates a shared line even when one provider also edits its neighbour', () => {
    const both = edited.replace('five', 'ten');
    expect(merge({ textPatch }, lines(both))).toMatchObject({ status: 'merged', content: entity(both) });
  });

  it('deletes a shared line once while retaining the rest of both deletions', () => {
    expect(merge(lines('Gain five years of life.\n'), lines('Ascension\n')))
      .toMatchObject({ status: 'merged', content: entity('') });
  });

  it('reports the original line for conflicting edits, including insertions inside a deletion', () => {
    const conflict = { status: 'conflict', conflicts: [{ pointer: '/worldbook/content', line: 2 }] };
    expect(merge({ textPatch }, lines(body.replace('three', 'four')))).toMatchObject(conflict);
    const inserted = lines(body.replace('Ascension\n', 'Ascension\nA\n'));
    expect(merge(inserted, lines(body.replace('Ascension\n', 'Ascension\nB\n')))).toMatchObject(conflict);
    expect(merge(inserted, lines('Gain five years of life.\n'))).toMatchObject(conflict);
  });

  it('requires a whole-body provider to agree with every local edit', () => {
    const whole = generateWorkshopEntryEdits(original, entity(edited));
    expect(merge({ textPatch }, whole)).toMatchObject({ status: 'merged', content: entity(edited) });
    expect(merge({ textPatch }, whole, lines(body.replace('five', 'ten')))).toMatchObject({ status: 'conflict' });
  });
});

describe('three-way text patches', () => {
  const base = 'A\nB\nC\nD\n';
  const earlier = 'A\nC\nD\n';
  const originals = new Map([['1.0.0', earlier], ['1.1.0', base]]);
  function install(current: string, ...edits: [string, string][]) {
    return createWorkshopEntryPatchMerger({
      ...target,
      original: entity(current),
      historicalOriginal(version) {
        const original = originals.get(version);
        return original === undefined ? undefined : entity(original);
      },
    })(edits.map(([version, value], loadOrder) => ({
      ...generateWorkshopEntryEdits(entity(originals.get(version) ?? current), entity(value), version),
      packageId: 'mod' + loadOrder, version: '1.0.0', entryId: 'edit', loadOrder,
    })));
  }

  function installHunks(original: string, current: string, diff: string) {
    const baseHash = 'sha256:' + createHash('sha256').update(original).digest('hex');
    return createWorkshopEntryPatchMerger({
      ...target, original: entity(current), historicalOriginal: () => entity(original),
    })([{ packageId: 'mod', version: '1.0.0', entryId: 'edit', loadOrder: 0,
      textPatch: { baseVersion: '1.0.0', baseHash, diff } }]);
  }

  it('deduplicates an upstream insertion aligned to the opposite side of a repeated line', () => {
    const current = 'A\nB\nB\nC\n';
    expect(installHunks('A\nB\nC\n', current, '@@ -1,0 +2 @@\n+B\n'))
      .toMatchObject({ status: 'merged', content: entity(current), changes: [] });
  });

  it.each(['\n', '\r\n'])('preserves a single separator when the owner changes the final %j', lf => {
    expect(installHunks('A' + lf, 'A', '@@ -1,0 +2 @@\n+B\n'))
      .toMatchObject({ status: 'merged', content: entity('A' + lf + 'B\n') });
    const diff = '@@ -1 +1,2 @@\n-A\n\\ No newline at end of file\n+A' + lf + '+B\n';
    expect(installHunks('A', 'A' + lf, diff))
      .toMatchObject({ status: 'merged', content: entity('A' + lf + 'B\n') });
  });

  it.each([
    ['A\n', 'A', 'B\n', 'B'],
    ['A', 'A\r\n', 'B', 'B\r\n'],
    ['A\r\n', 'A\n', 'B\r\n', 'B\n'],
  ])('combines independent final text and terminator edits on %j', (before, ending, text, expected) => {
    const patch = (value: string) => generateWorkshopEntryEdits(entity(before), entity(value), '1.0.0').textPatch!;
    for (const [current, authored] of [[ending, text], [text, ending]] as const) {
      expect(installHunks(before, current, patch(authored).diff))
        .toMatchObject({ status: 'merged', content: entity(expected) });
    }
  });

  it('combines final-line edits across providers but still rejects competing text', () => {
    const ending = lines(body.trimEnd());
    const text = lines(body.replace('five', 'ten'));
    expect(merge(ending, text)).toMatchObject({ status: 'merged', content: entity(body.trimEnd().replace('five', 'ten')) });
    expect(merge(ending, text, lines(body.replace('five', 'six')))).toMatchObject({
      status: 'conflict', conflicts: [{ contributors: [{ packageId: 'mod1' }, { packageId: 'mod2' }] }],
    });
  });

  it.each([
    ['A\n', 'A', 'A\nB', 'A\nB'],
    ['A', 'A\n', 'A\nB', 'A\nB'],
    ['A', '', 'A\n\nB', '\nB'],
    ['A\r\n', 'Z', 'A\r\nB', 'Z\r\nB'],
  ])('keeps the same append boundary for owner and provider edits on %j with %j', (before, change, append, expected) => {
    const patch = (value: string) => generateWorkshopEntryEdits(entity(before), entity(value), '1.0.0').textPatch!;
    const merged = { status: 'merged', content: entity(expected) };
    expect(installHunks(before, change, patch(append).diff)).toMatchObject(merged);
    expect(installHunks(before, append, patch(change).diff)).toMatchObject(merged);
    expect(install(before, ['2.0.0', change], ['2.0.0', append])).toMatchObject(merged);
  });

  it('orders an append repeating the last line after the earlier provider and deduplicates it', () => {
    expect(install('A', ['2.0.0', 'A\nB'], ['2.0.0', 'A\nA'], ['2.0.0', 'A\nA']))
      .toMatchObject({ status: 'merged', content: entity('A\nB\nA') });
  });

  it('separates ordered suffixes after combining final text and terminator edits', () => {
    const text = body.replace('five', 'ten');
    expect(merge(lines(body.trimEnd()), lines(text), lines(body + 'B'), lines(body + 'C')))
      .toMatchObject({ status: 'merged', content: entity(text + 'B\nC') });
  });

  it('maps edits past a large pure insertion or deletion without a general alignment', () => {
    const large = 'A\n' + 'X\n'.repeat(4097) + 'B\n';
    expect(installHunks('A\nB\n', large, '@@ -2 +2 @@\n-B\n+b\n'))
      .toMatchObject({ status: 'merged', content: entity(large.replace('B', 'b')) });
    expect(installHunks(large, 'A\nB\n', '@@ -4099 +4099 @@\n-B\n+b\n'))
      .toMatchObject({ status: 'merged', content: entity('A\nb\n') });
  });

  it('distinguishes the alignment budget from a conflicting line', () => {
    expect(installHunks('A\nB\n', 'X\n'.repeat(4097), '@@ -1 +1 @@\n-A\n+a\n'))
      .toMatchObject({ status: 'invalid-patch', failures: [{ failure: { reason: 'text-alignment-limit' } }] });
  });

  it('rejects a historical body whose untouched lines disagree with the signed hash', () => {
    expect(createWorkshopEntryPatchMerger({
      ...target, original: entity('New preface\n' + body),
      historicalOriginal: () => entity(body.replace('five', 'seven')),
    })([{ packageId: 'mod', version: '1.0.0', entryId: 'edit', loadOrder: 0,
      textPatch: { ...textPatch, diff: '@@ -1 +1 @@\n-Ascension\n+Awakening\n' } }])).toMatchObject({ status: 'invalid-patch', failures: [{ failure: { reason: 'text-base-mismatch' } }] });
  });

  it('checks JSON operations against the selected original even when its text can rebase', () => {
    const current = 'Preface\n' + body;
    const apply = createWorkshopEntryPatchMerger({ ...target, original: entity(current), historicalOriginal: () => original });
    const check = (value: string) => apply([{
      packageId: 'mod', version: '1.0.0', entryId: 'edit', loadOrder: 0, textPatch,
      patch: [{ op: 'test', path: '/worldbook/content', value }],
    }]);
    expect(check(body)).toMatchObject({ status: 'invalid-patch', failures: [{ failure: { reason: 'operation-failed' } }] });
    expect(check(current)).toMatchObject({ status: 'merged', content: entity('Preface\n' + edited) });
  });

  it('subtracts owner deletions before combining the remaining provider deletions', () => {
    expect(install('A\nD\n', ['1.1.0', 'C\nD\n'], ['1.1.0', 'A\nB\n']))
      .toMatchObject({ status: 'merged', content: entity('') });
  });

  it('projects independent releases into current coordinates before merging and ordering suffixes', () => {
    const current = 'X\nA\nB\nC\nD\nE\n';
    const first: [string, string] = ['1.0.0', 'A\nc\nD\nfirst\n'];
    const second: [string, string] = ['1.1.0', 'A\nb\nC\nD\nsecond\n'];
    const third: [string, string] = ['1.2.0', current.replace('D', 'd')];
    expect(install(current, first, second, third)).toMatchObject({
      status: 'merged', content: entity('X\nA\nb\nc\nd\nE\nfirst\nsecond\n'),
    });
    expect(install(current, first, ['1.1.0', base.replace('C', 'other')])).toMatchObject({
      status: 'conflict', conflicts: [{ line: 4, contributors: [{ packageId: 'mod0' }, { packageId: 'mod1' }] }],
    });
  });

  it('recognizes an adopted edit even if the signed hunks divide the change differently', () => {
    const diff = '@@ -2 +1,0 @@\n-B\n@@ -3 +2 @@\n-C\n+x\n';
    expect(installHunks(base, 'A\nx\nD\n', diff))
      .toMatchObject({ status: 'merged', changes: [], contributors: [{ packageId: 'mod' }] });
  });

  it.each([
    '@@ -2 +2 @@\n-B\n+x\n',
    '@@ -2,0 +3 @@\n+x\n',
  ])('refuses an ambiguous edit among repeated lines (%j)', diff => {
    expect(installHunks('A\nB\nB\nC\n', 'A\nB\nC\n', diff))
      .toMatchObject({ status: 'conflict', conflicts: [{ baseVersion: '1.0.0' }] });
  });

  it.each([
    ['A\nb\nC\nD\n', 'A\nother\nC\nD\n', 2],
    ['A\nD\n', 'A\nB\ninsert\nC\nD\n', 3],
    ['A\nD\n', 'A\nB\nc\nD\n', 3],
    ['A\ninsert\nB\nC\nD\n', 'A\nother\nB\nC\nD\n', 2],
  ] as const)('reports owner conflicts on the signed baseline of %j against %j', (current, edited, line) => {
    expect(install(current, ['1.1.0', edited])).toMatchObject({
      status: 'conflict', conflicts: [{ baseVersion: '1.1.0', line, contributors: [{ packageId: 'mod0' }] }],
    });
  });
});
