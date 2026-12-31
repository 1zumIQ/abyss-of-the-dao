import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenderedSection } from './__fixtures__/RenderedSection';

function findTextNode(root: ParentNode, text: string): { node: Text; matchOffset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const matchOffset = node.textContent?.indexOf(text) ?? -1;
    if (matchOffset >= 0) return { node: node as Text, matchOffset };
    node = walker.nextNode();
  }
  throw new Error(`Expected text node containing "${text}"`);
}

function selectRange({
  root = document.body,
  startText,
  startOffset,
  endText = startText,
  endOffset,
}: {
  root?: ParentNode;
  startText: string;
  startOffset: number;
  endText?: string;
  endOffset: number;
}) {
  const startMatch = findTextNode(root, startText);
  const endMatch = findTextNode(root, endText);
  const range = document.createRange();
  range.setStart(startMatch.node, startMatch.matchOffset + startOffset);
  range.setEnd(endMatch.node, endMatch.matchOffset + endOffset);

  const selection = window.getSelection();
  if (!selection) throw new Error('Expected selection API');
  selection.removeAllRanges();
  selection.addRange(range);
}

function copyFromMarkdownSection() {
  const clipboard = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      setData: vi.fn((type: string, value: string) => {
        clipboard.set(type, value);
      }),
    },
  });

  const target = window.getSelection()?.anchorNode?.parentElement;
  if (!target) throw new Error('Expected a selection target');
  target.dispatchEvent(event);

  return { clipboard, event };
}

describe('MarkdownSection source copy', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
  });

  it('copies selected paragraph text as markdown plain text', () => {
    render(
      <RenderedSection
        value="第一段普通文本"
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '第一段普通文本', startOffset: 3, endOffset: 7 });
    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.get('text/plain')).toBe('普通文本');
    expect(clipboard.get('text/markdown')).toBe('普通文本');
  });

  it('preserves inline markdown formatting for partial selections', () => {
    render(
      <RenderedSection
        value="这是 **重要设定** 和 `灵力`。"
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '重要设定', startOffset: 0, endOffset: 2 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('**重要**');

    selectRange({ startText: '灵力', startOffset: 0, endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('`灵`');
  });

  it('preserves explicit markdown links', () => {
    render(
      <RenderedSection
        value="查看 [境界](https://example.com)。"
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '境界', startOffset: 0, endOffset: 2 });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('[境界](https://example.com)');
  });

  it('keeps list markers for partial cross-item selections', () => {
    render(
      <RenderedSection
        value={'- 第一项内容\n- 第二项内容'}
        excludeNames={[]}
      />,
    );

    selectRange({
      startText: '第一项内容',
      startOffset: 1,
      endText: '第二项内容',
      endOffset: 2,
    });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('- 一项内容\n- 第二');
  });

  it('preserves blank lines between selected paragraphs', () => {
    render(
      <RenderedSection
        value={'第一段内容\n\n第二段内容'}
        excludeNames={[]}
      />,
    );

    selectRange({
      startText: '第一段内容',
      startOffset: 0,
      endText: '第二段内容',
      endOffset: 3,
    });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('第一段内容\n\n第二段');
  });

  it('keeps fenced code blocks for selected code lines', () => {
    render(
      <RenderedSection
        value={'```ts\nconst a = 1;\nconst b = 2;\n```'}
        excludeNames={[]}
      />,
    );

    selectRange({ startText: 'const a = 1;', startOffset: 0, endOffset: 'const a = 1;'.length });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('```ts\nconst a = 1;\n```');
  });

  it('copies template syntax verbatim while keeping authored code fences', async () => {
    const directive = '@@if getvar("地点")';
    const example = '<%= example %>';
    const source = [directive, '', '地点 <%= name %>', '', '```ejs-template', example, '```'].join('\n');
    render(<RenderedSection value={source} excludeNames={[]} />);
    screen.getByRole('group').toggleAttribute('open');
    await screen.findAllByRole('code');

    selectRange({
      startText: '@@if', startOffset: 0,
      endText: example, endOffset: example.length,
    });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe(source);
  });

  const branches = '之前\n\n<% if (close) { %>\n### 态度\n\n以**师兄** 相称\n<% } else { %>\n- 客气\n<% } %>\n\n之后';

  it('copies text inside a condition without the condition', () => {
    render(<RenderedSection value={branches} excludeNames={[]} />);

    selectRange({ startText: '态度', startOffset: 0, endText: '相称', endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('### 态度\n\n以**师兄** 相');
  });

  it('copies a condition with its tags when the selection reaches past it', () => {
    render(<RenderedSection value={branches} excludeNames={[]} />);

    selectRange({ startText: '之前', startOffset: 0, endText: '之后', endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe(branches.slice(0, -1));
  });

  it('counts only the author’s text around a condition and a value in a sentence', () => {
    render(<RenderedSection value="主形态: <%= form %><% if (dual) { %>（交织：<%= second %>）<% } %>，随后消散。" excludeNames={[]} />);

    selectRange({ startText: '，随后消散', startOffset: 1, endOffset: 3 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('随后');
    selectRange({ startText: '主形态', startOffset: 1, endText: 'second', endOffset: 3 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('形态: <%= form %>（交织：<%= second %>');
    selectRange({ startText: '主形态', startOffset: 1, endText: '，随后', endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('形态: <%= form %><% if (dual) { %>（交织：<%= second %>）<% } %>，');
  });

  it('copies the tags of the entries a selection reaches', () => {
    const includes = ['甲', '乙', '丙'].map((name) => `<%- await getwi(null, '${name}') -%>`);
    render(<RenderedSection value={includes.join('\n')} excludeNames={[]} />);

    selectRange({ startText: '甲', startOffset: 0, endText: '乙', endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe(includes.slice(0, 2).join('\n'));
  });

  it.each([
    ['ends', 'first\n\n<% const secret = 1; %>', 'first'],
    ['ends', 'first\n\n<%- await getwi(null, "secret") %>', 'first'],
    ['ends', 'first <%= secret %>', 'first'],
    ['starts', '<%= secret %> last', 'last'],
    ['starts', '<%- await getwi(null, "secret") %>\n\nlast', 'last'],
  ])('leaves out template code the selection only touches where it %s: %s', (edge, source, expected) => {
    render(<RenderedSection value={source} excludeNames={[]} />);
    const touched = screen.queryByRole('group')?.querySelector('li') ?? screen.queryByRole('group') ?? screen.getByTitle(/secret/);
    const text = findTextNode(document.body, expected).node;
    const range = document.createRange();
    if (edge === 'ends') { range.setStart(text, 0); range.setEnd(touched, 0); }
    else { range.setStart(touched, touched.childNodes.length); range.setEnd(text, text.length); }
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);

    expect(copyFromMarkdownSection().clipboard.get('text/plain')?.trim()).toBe(expected);
  });

  it('does not copy generated term links as explicit markdown links', () => {
    render(
      <RenderedSection
        value="相关设定：境界"
        excludeNames={[]}
        loreLinks={[
          {
            terms: ['境界'],
            href: '/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
          },
        ]}
      />,
    );

    expect(screen.getByRole('link', { name: '境界' })).toBeInTheDocument();

    selectRange({ startText: '境界', startOffset: 0, endOffset: 2 });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('境界');
  });

  it('copies every kind of block the page shows', () => {
    const source = [
      '# 卷一', '###### 小注', '> 引言\n>\n> - 甲\n>   - 乙', '3. 三\n4. 四', '第一行\n第二行', '---',
      '| 名 | 境界 |\n| --- | --- |\n| 林 | **元婴** |', '![山门](https://example.com/a.png)', '[宗门](https://example.com "山门")', '尾',
    ].join('\n\n');
    render(<RenderedSection value={source} excludeNames={[]} />);

    selectRange({ startText: '卷一', startOffset: 0, endText: '尾', endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe(source);
  });

  it('copies tags the page shows as text', () => {
    render(<RenderedSection value={'<rank>元婴</rank>\n<loyal>信任</loyal>'} excludeNames={[]} />);

    selectRange({ startText: '<loyal>', startOffset: 0, endText: '信任', endOffset: 2 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('<loyal>信任');
  });

  it('leaves the words of one table cell to the browser', () => {
    render(<RenderedSection value={'| 名 |\n| --- |\n| 林若悠 |'} excludeNames={[]} />);

    selectRange({ startText: '林若悠', startOffset: 0, endOffset: 1 });
    expect(copyFromMarkdownSection().event.defaultPrevented).toBe(false);
  });

  it('copies a shared passage without its mark', () => {
    render(<RenderedSection value="她是**林若悠**，剑修。" sharedFragment="林若悠，剑" excludeNames={[]} />);

    selectRange({ startText: '她是', startOffset: 0, endText: '修。', endOffset: 2 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('她是**林若悠**，剑修。');
  });

  it('falls back to default copy when the selection leaves the markdown section', () => {
    render(
      <>
        <RenderedSection
          value="正文内容"
          excludeNames={[]}
        />
        <p>外部内容</p>
      </>,
    );

    selectRange({
      startText: '正文内容',
      startOffset: 0,
      endText: '外部内容',
      endOffset: 2,
    });
    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(false);
    expect(clipboard.size).toBe(0);
  });

  it('falls back to default copy for collapsed selections', () => {
    render(
      <RenderedSection
        value="正文内容"
        excludeNames={[]}
      />,
    );

    const { node, matchOffset } = findTextNode(document.body, '正文内容');
    const range = document.createRange();
    range.setStart(node, matchOffset + 1);
    range.collapse(true);
    const selection = window.getSelection();
    if (!selection) throw new Error('Expected selection API');
    selection.removeAllRanges();
    selection.addRange(range);

    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(false);
    expect(clipboard.size).toBe(0);
  });
});
