import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { ModalFrame } from '@daoyuan/modal/frame';
import { MOBILE_MODAL_QUERY } from '@daoyuan/modal/layout';

import { MarkdownSection } from './MarkdownSection';

function SelectChinese() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>Use Chinese</button>;
}

describe('MarkdownSection rendering', () => {
  it('renders zero-width spacer lines between list items as blank Markdown lines', () => {
    render(
      <MarkdownSection
        value={'1. 灵\u200b根\n\u200b\n2. 突破\n\n```text\n甲\n\u200b\n乙\n```'}
        excludeNames={[]}
      />,
    );

    expect(screen.getAllByRole('listitem').map((item) => item.textContent?.trim())).toEqual(['灵\u200b根', '突破']);
    expect(screen.getByRole('code').textContent).toBe('甲\n\u200b\n乙\n');
  });

  it('folds Tavern controls while preserving their source and linking terms only in prose', async () => {
    const directive = '@@if getvar("绯红府邸") === "**原文**标点　不变"';
    render(
      <MarkdownSection
        value={`${directive}\n# 藏身阁\n\n位于绯红府邸。`}
        excludeNames={[]}
        loreLinks={[{ terms: ['绯红府邸'], href: '/lore/manor' }]}
      />,
    );

    const disclosure = screen.getByRole('group');
    expect(disclosure).toHaveProperty('open', false);
    disclosure.toggleAttribute('open');
    expect(await within(disclosure).findByRole('code')).toHaveTextContent(directive, { normalizeWhitespace: false });
    expect(screen.getByRole('heading', { name: '藏身阁' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '绯红府邸' })).toHaveAttribute('href', '/lore/manor');
  });

  describe('with a condition in a sentence', () => {
    const sentence = '神色<% if (close) { %>温和，<%= mood %>地笑<% } %>了';

    it.each([
      ['search', { searchQuery: '色温' }, '色温'],
      ['share', {
        sharedFragment: '色温和，mood地',
        SharedFragmentHighlightComponent: ({ children }: { children: ReactNode }) => <mark>{children}</mark>,
      }, '色温和，mood地'],
    ])('names the condition once under a %s highlight that enters it', (_kind, props, highlighted) => {
      render(<MarkdownSection value={sentence} excludeNames={[]} {...props} />);

      const mark = screen.getByRole('mark');
      expect(screen.getAllByText('close')).toHaveLength(1);
      expect(mark).toContainElement(screen.getByText('close'));
      expect(mark.textContent.replace(/if close/, '')).toBe(highlighted);
      expect(screen.getByRole('paragraph').textContent.replace(/if close/, '')).toBe('神色温和，mood地笑了');
    });
  });

  it('keeps typography inside authored fenced and inline code exactly as written', () => {
    const example = '<%= "**功法**名称　原文" %>';
    render(
      <MarkdownSection
        value={[`\`\`\`ejs\n${example}\n\`\`\``, `文中的 \`${example}\``].join('\n\n')}
        excludeNames={[]}
      />,
    );

    expect(screen.getAllByRole('code').map((code) => code.textContent?.trim())).toEqual([example, example]);
  });

  it('closes a term popover before its parent modal and restores the term link focus', () => {
    const onClose = vi.fn();
    const view = render(
      <ModalFrame ariaLabel="Character details" onRequestClose={onClose}>
        <MarkdownSection
          value="东极青木域"
          excludeNames={[]}
          characterLinks={[{
            terms: ['苏琉璃', '东极青木域'],
            href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
            target: { kind: 'character', name: '苏琉璃' },
          }]}
          loreLinks={[{
            terms: ['东极青木域'],
            href: '/v52/lore/location/89',
            target: {
              kind: 'lore',
              entry: { category: '地点', title: '东极青木域' },
            },
          }]}
        />
      </ModalFrame>,
    );
    try {
      const term = screen.getByRole('link', { name: '东极青木域' });
      fireEvent.click(term);
      const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
      expect(within(popover.shadowRoot as unknown as HTMLElement)
        .getByRole('dialog')).toBeInTheDocument();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(popover).not.toBeInTheDocument();
      expect(term).toHaveFocus();
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
    }
  });

  it('keeps headings below the page title and renders authored tables', () => {
    render(
      <MarkdownSection
        value={'# 一级标题\n\n## 二级标题\n\n###### 六级标题\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |'}
        excludeNames={[]}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: '一级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: '二级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 6, name: '六级标题' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('closes an open term popover on locale change and reopens with current copy and navigation', () => {
    const previousLanguage = document.documentElement.lang;
    setClientLocale('en');
    const characterLink = {
      terms: ['苏琉璃', '东极青木域'],
      href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
      target: { kind: 'character' as const, name: '苏琉璃' },
    };
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        entry: { category: '地点', title: '东极青木域' },
      },
    };
    const onNavigateCharacterLink = vi.fn();
    const view = render(
      <LocaleProvider>
        <SelectChinese />
        <MarkdownSection
          value="东极青木域"
          excludeNames={[]}
          characterLinks={[characterLink]}
          loreLinks={[loreLink]}
          onNavigateCharacterLink={onNavigateCharacterLink}
        />
      </LocaleProvider>,
    );
    try {
      fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));
      const originalPopover = document.querySelector<HTMLElement>('dao-term-popover')!;
      expect(within(originalPopover.shadowRoot as unknown as HTMLElement)
        .getByRole('button', { name: 'Open entry' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
      expect(document.querySelector('dao-term-popover')).toBeNull();

      fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));
      const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
      const ui = within(popover.shadowRoot as unknown as HTMLElement);
      fireEvent.click(ui.getByRole('button', { name: /苏琉璃/ }));
      fireEvent.click(ui.getByRole('button', { name: '打开词条' }));
      expect(onNavigateCharacterLink).toHaveBeenCalledWith(characterLink, '东极青木域');
      expect(document.querySelector('dao-term-popover')).toBeNull();
    } finally {
      view.unmount();
      setClientLocale('en');
      document.documentElement.lang = previousLanguage;
    }
  });

  it.each([
    ['desktop', 'key release', '灵气修行'],
    ['phone', 'key release', null],
    ['desktop', 'sharing activation after selection', '灵气修行'],
  ])('reports the %s selection on %s', (layout, event, expected) => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: query === MOBILE_MODAL_QUERY ? layout === 'phone' : query === '(pointer: fine)',
    }) as MediaQueryList);
    const onFragmentSelectionChange = vi.fn();
    const props = { value: '灵气修行', excludeNames: [] };
    const enabled = <MarkdownSection {...props} onFragmentSelectionChange={onFragmentSelectionChange} />;
    const view = render(event === 'key release' ? enabled : <MarkdownSection {...props} />);
    try {
      const paragraph = screen.getByText(props.value);
      window.getSelection()!.selectAllChildren(paragraph);
      if (event === 'key release') fireEvent.keyUp(paragraph);
      else view.rerender(enabled);
      expect(onFragmentSelectionChange).toHaveBeenLastCalledWith(expected);
    } finally {
      window.getSelection()?.removeAllRanges();
      view.unmount();
      matchMedia.mockRestore();
    }
  });
});
