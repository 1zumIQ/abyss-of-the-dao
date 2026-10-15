import { describe, expect, it } from 'vitest';
import { __ogLayoutForTest } from './og-render';

type TestFragmentLine = Parameters<typeof __ogLayoutForTest.getFragmentLineLayout>[0];

function contextTextLine(text: string, role: 'before' | 'after' = 'after'): TestFragmentLine {
  return { kind: 'text', text, role };
}

function selectedTextLine(text: string): TestFragmentLine {
  return { kind: 'text', text, role: 'selected' };
}

describe('OG fragment context layout', () => {
  const longContextText = '混元道体天生近道灵台澄澈万法不侵'.repeat(5);
  const longSelectedText = '身份：商家遗女凡人商队主气运深厚亲和力卓绝'.repeat(3);
  const sharedMessage = '测试一个比较长的选区分享 OG，'.repeat(8);

  it('uses the available right-side width before wrapping context text', () => {
    const line = contextTextLine('青莲剑气绕身三寸不散凝成细密护体灵纹映照眉心紫府');
    const layout = __ogLayoutForTest.getFragmentLineLayout(line, 'context', 0, 3);

    expect(layout.visualLines).toHaveLength(1);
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

  it('caps selected text to complete visual rows inside the blue box content budget', () => {
    const lines = [
      selectedTextLine(longSelectedText),
      selectedTextLine(longSelectedText.replace('身份', '外貌')),
      selectedTextLine(longSelectedText.replace('身份', '技艺')),
    ];
    const layout = __ogLayoutForTest.getSelectedFragmentLayout(lines, 239);

    expect(layout.lines).toEqual(lines.slice(0, 2));
    expect(layout.contentHeight).toBeLessThanOrEqual(layout.contentBudgetHeight);
  });

  it('keeps the fragment share message ellipsis inside the third visual row', () => {
    const layout = __ogLayoutForTest.getMessageLayout(sharedMessage);
    const lastLine = layout.visualLines.at(-1);
    const renderedText = layout.visualLines
      .flatMap((line) => line.segments.map((segment) => segment.text))
      .join('');

    expect(layout.visualLines).toHaveLength(3);
    expect(renderedText).toMatch(/\.\.\.$/);
    expect(lastLine).toBeDefined();
    if (!lastLine) throw new Error('Expected a final visual line');
    expect(lastLine.contentWidthPx).toBeLessThanOrEqual(lastLine.widthPx);
  });

});
