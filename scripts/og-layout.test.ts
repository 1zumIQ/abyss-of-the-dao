import { __ogLayoutForTest } from '../api/og';

function contextTextLine(text: string, role: 'before' | 'after' = 'after') {
  return { kind: 'text', text, role };
}

describe('OG fragment context layout', () => {
  const longContextText = '混元道体天生近道灵台澄澈万法不侵'.repeat(5);

  it('uses the available right-side width before wrapping context text', () => {
    const line = contextTextLine('青莲剑气绕身三寸不散凝成细密护体灵纹映照眉心紫府');
    const layout = __ogLayoutForTest.getFragmentLineLayout(line, 'context', 0, 3);

    expect(layout.visualLines).toHaveLength(1);
    expect(layout.visualLines[0]?.widthPx).toBeGreaterThanOrEqual(640);
  });

  it('spends the before/after budget by visual lines instead of source lines', () => {
    const longLine = contextTextLine(longContextText);
    const fitted = __ogLayoutForTest.fitContextLines(
      [
        longLine,
        contextTextLine('这是一条后续短句'),
        contextTextLine('这是第三条后续短句'),
      ],
      'after',
      3
    );
    const layout = __ogLayoutForTest.getFragmentLineLayout(longLine, 'context', 0, 3);

    expect(layout.visualLines).toHaveLength(3);
    expect(fitted).toEqual([longLine]);
  });

  it('keeps a later long context line capped to the remaining visual budget', () => {
    const shortLine = contextTextLine('她在殿外停步。');
    const longLine = contextTextLine(longContextText);
    const fitted = __ogLayoutForTest.fitContextLines([shortLine, longLine], 'after', 3);
    const visualLineCount = fitted.reduce((sum, line, index) => {
      return sum + __ogLayoutForTest.getFragmentLineLayout(line, 'context', index, line.visualLineLimit ?? 3).visualLines.length;
    }, 0);

    expect(fitted).toEqual([shortLine, { ...longLine, visualLineLimit: 2 }]);
    expect(visualLineCount).toBeLessThanOrEqual(3);
  });
});
