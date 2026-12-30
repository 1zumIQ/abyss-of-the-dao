import { createTestTextPatch } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it } from 'vitest';

import { textDiff, textPatchDiff, writtenTextPatchDiff } from './text-patch-diff';

function summary(rows: ReturnType<typeof writtenTextPatchDiff>['rows']) {
  return rows.map((row) => row.kind === 'line'
    ? `${row.line.kind} ${row.line.number ?? '-'} ${row.line.parts.map((part) => part.text).join('')}`
    : row.kind === 'gap' ? `gap ${row.count}` : 'head');
}

describe('writtenTextPatchDiff', () => {
  it('draws each hunk at its declared lines with the unchanged lines between them as gaps', () => {
    const diff = '@@ -3,2 +3,2 @@\n c\n-d\n+D\n@@ -9,0 +10 @@\n+j\n';
    const result = writtenTextPatchDiff(diff);
    expect(summary(result.rows)).toEqual(['gap 2', 'same 3 c', 'del - d', 'ins 4 D', 'gap 5', 'ins 10 j']);
    expect([result.added, result.removed]).toEqual([2, 1]);
  });

  it('ignores a missing final newline marker and carriage returns', () => {
    const result = writtenTextPatchDiff('@@ -1 +1 @@\r\n-a\r\n\\ No newline at end of file\n+b\n');
    expect(summary(result.rows)).toEqual(['del - a', 'ins 1 b']);
  });
});

it('reads a text on one side only as wholly added or removed', () => {
  expect(summary(textDiff(null, 'a\nb').rows)).toEqual(['ins 1 a', 'ins 2 b']);
  expect(summary(textDiff('a\nb', null).rows)).toEqual(['del - a', 'del - b']);
});

it('shows only the signed hunk when its context fits but the untouched body changed', () => {
  const result = textPatchDiff(createTestTextPatch('5.4.0'), { ownerVersion: '5.4.0', original: { worldbook: { content: 'Ascension\nAnother ending\n' } } });
  expect(result.status).toBe('text-base-mismatch');
  expect(summary(result.rows)).toEqual(['del - Ascension', 'ins 1 Awakening']);
});
