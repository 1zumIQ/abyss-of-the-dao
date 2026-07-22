/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';

import { WorkshopHeader } from './WorkshopHeader';

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
}));

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;

describe('WorkshopHeader', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/configurations');
  });

  it('presents the configuration route as a local preview on desktop and mobile', async () => {
    render(<WorkshopHeader />);

    expect(screen.getByRole('link', { name: '创意工坊' }))
      .toHaveAttribute('href', '/workshop');
    expect(screen.queryByText('道')).not.toBeInTheDocument();
    expect(screen.queryByText('DaoYuan Workshop')).not.toBeInTheDocument();

    const desktopNavigation = screen.getByRole('navigation', {
      name: 'Workshop 主导航',
    });
    const desktopPreviewLink = within(desktopNavigation).getByRole('link', {
      name: '本地预览',
    });

    expect(desktopPreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(desktopPreviewLink).toHaveAttribute('aria-current', 'page');
    expect(within(desktopNavigation).queryByText('我的配置')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '打开导航菜单' }));

    const mobileDialog = await screen.findByRole('dialog');

    expect(mobileDialog).toHaveClass('c-workshop-sheet');
    expect(mobileDialog).toHaveAccessibleDescription('选择创意工坊区域或返回 Wiki。');
    const mobileNavigation = await screen.findByRole('navigation', {
      name: 'Workshop 移动端导航',
    });
    const mobilePreviewLink = within(mobileNavigation).getByRole('link', {
      name: '本地预览',
    });

    expect(mobilePreviewLink).toHaveAttribute('href', '/workshop/configurations');
    expect(mobilePreviewLink).toHaveAttribute('aria-current', 'page');
    expect(mobilePreviewLink).toHaveClass('c-workshop-sheet__link');
    expect(mobilePreviewLink.querySelector('.c-workshop-sheet__link-icon'))
      .toBeInTheDocument();
    expect(within(mobileNavigation).queryByText('我的配置')).not.toBeInTheDocument();

    fireEvent.click(within(mobileDialog).getByRole('button', {
      name: '关闭导航菜单',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('presents the authoring center as navigation instead of a duplicate CTA on its routes', () => {
    mockUsePathname.mockReturnValue('/workshop/dashboard');

    render(<WorkshopHeader />);

    const desktopNavigation = screen.getByRole('navigation', {
      name: 'Workshop 主导航',
    });
    const creatorLink = within(desktopNavigation).getByRole('link', {
      name: '创作中心',
    });

    expect(creatorLink).toHaveClass('c-workshop-nav-link');
    expect(creatorLink).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link', { name: '创作中心' })).toHaveLength(1);
  });
});
