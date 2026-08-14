/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { editorSectionFromPathname } from '../routes';
import { DraftEditorMobileChrome } from './DraftEditorMobileChrome';

const mockUsePathname = vi.hoisted(
  () => vi.fn(() => '/workshop/drafts/draft-1/basic'),
);
const mockPrefetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ prefetch: mockPrefetch, push: mockPush }),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderChrome() {
  return render(
    <MobileShell
      tabs={[]}
      brand="道渊工坊"
      title="创作中心"
      linkComponent={TestLink}
    >
      <DraftEditorMobileChrome
        draftId="draft-1"
        title="勇敢妞妞"
      />
    </MobileShell>,
  );
}

describe('DraftEditorMobileChrome', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    mockPrefetch.mockClear();
    mockPush.mockClear();
  });

  it('registers draft identity, editor destinations, and the current section', async () => {
    renderChrome();

    await flushPendingUpdates();
    expect(document.querySelector('.c-mobile-shell-title__page'))
      .toHaveTextContent('勇敢妞妞');

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    await flushPendingUpdates();

    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent))
      .toEqual([
        '返回创作中心',
        '基本信息',
        '内容条目',
        'README',
        '图片与样式',
        '依赖与冲突',
        '版本与提交',
      ]);
    expect(within(menu).getByRole('menuitem', { name: '基本信息' })
      .querySelector('.c-mobile-menu__trailing')).not.toBeNull();

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'README' }));
    await flushPendingUpdates();
    expect(mockPrefetch).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
  });

  it('resolves known sections and fails closed to basic for an unknown draft suffix', () => {
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/release').id)
      .toBe('release');
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/unknown').id)
      .toBe('basic');
  });
});
