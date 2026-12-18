import { describe, expect, it } from 'vitest';

import { reviewTextPatchDiff, writtenTextPatchDiff } from './text-patch-diff';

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

describe('reviewTextPatchDiff', () => {
  const original = { worldbook: { content: 'a\nb\nc\nd\ne' } };

  it('applies the edit to the original body it was made against', () => {
    const result = reviewTextPatchDiff('@@ -1,2 +1,2 @@\n a\n-b\n+B\n', original);
    expect(result.applied).toBe(true);
    expect(summary(result.rows)).toEqual(['same 1 a', 'del - b', 'ins 2 B', 'same 3 c', 'gap 2']);
  });

  it('draws the edit as written when it does not apply or there is no original', () => {
    expect(reviewTextPatchDiff('@@ -1,2 +1,2 @@\n a\n-x\n+B\n', original).applied).toBe(false);
    expect(reviewTextPatchDiff('@@ -1,2 +1,2 @@\n a\n-b\n+B\n').applied).toBe(false);
  });
});
