import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';

import { MarkdownSection } from './MarkdownSection';

function SelectChinese() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>Use Chinese</button>;
}

describe('MarkdownSection rendering', () => {
  it('uses the shared page-safe heading and GFM presentation contract', () => {
    render(
      <MarkdownSection
        value={'# 一级标题\n\n## 二级标题\n\n###### 六级标题\n\n~~旧说明~~\n\n| 名称 | 状态 |\n| --- | --- |\n| 示例 | 可用 |\n\n1. 第一步\n2. 第二步\n\n- [ ] 父任务\n  - 子项'}
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: '一级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: '二级标题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 6, name: '六级标题' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByText('旧说明').tagName).toBe('DEL');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('第一步').closest('ol')).not.toBeNull();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText('子项').closest('ul')).not.toBe(
      screen.getByText('父任务').closest('ul'),
    );
  });

  it('closes an open term popover on locale change and reopens with current copy and navigation', () => {
    const previousLanguage = document.documentElement.lang;
    setClientLocale('en');
    const characterLink = {
      terms: ['苏琉璃', '东极青木域'],
      href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
      target: { kind: 'character' as const, version: 'v52' as const, name: '苏琉璃' },
    };
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        version: 'v52' as const,
        entry: { id: 89, category: '地点' as const, title: '东极青木域' },
      },
    };
    const onNavigateCharacterLink = vi.fn();
    const view = render(
      <LocaleProvider>
        <SelectChinese />
        <MarkdownSection
          value="东极青木域"
          characterNames={[]}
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
      expect(originalPopover).not.toBeInTheDocument();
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
});
