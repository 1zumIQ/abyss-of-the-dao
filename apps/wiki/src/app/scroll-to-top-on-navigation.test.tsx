import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v53'));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation');
  return createNextNavigationMock({ usePathname: () => mockUsePathname() });
});

function renderComponent(skipPathnamePrefixes?: readonly string[], skipWhenSelector?: string) {
  return render(
    <ScrollToTopOnNavigation
      skipPathnamePrefixes={skipPathnamePrefixes}
      skipWhenSelector={skipWhenSelector}
    />,
  );
}

/** 模拟一次 Next push 导航:history.length +1 且 pathname 变化。 */
function pushNavigate(rerender: () => void, nextPathname: string) {
  window.history.pushState({}, '', nextPathname);
  mockUsePathname.mockReturnValue(nextPathname);
  rerender();
}

describe('ScrollToTopOnNavigation', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    mockUsePathname.mockReturnValue('/v53');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('push 导航(pathname 变化且 history.length 增加)以 instant 行为滚回顶部', () => {
    const { rerender } = renderComponent();

    pushNavigate(() => rerender(<ScrollToTopOnNavigation />), '/changelog');

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('首次渲染与 pathname 不变时不滚动', () => {
    const { rerender } = renderComponent();

    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('回退/前进(pathname 变化但 history.length 不变)不滚动,恢复交给 Next.js', () => {
    const { rerender } = renderComponent();

    mockUsePathname.mockReturnValue('/v52');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('replace 导航(pathname 变化但 history.length 不变)不滚动', () => {
    const { rerender } = renderComponent();

    window.history.replaceState({}, '', '/changelog');
    mockUsePathname.mockReturnValue('/changelog');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('hash 锚点导航经 hashchange 同步基线后,后续回退不误判为 push', () => {
    const { rerender } = renderComponent();

    // 点击 changelog 版本目录锚点:length +1 但 pathname 不变
    window.history.pushState({}, '', '/changelog#version-5.2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    // 之后跨页回退:pathname 变化但 length 不变 → 不滚动
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('路由 modal 打开时(skipWhenSelector 命中)不滚动,背景滚动保持', () => {
    const dialog = document.createElement('section');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    const props = {
      skipPathnamePrefixes: ['/modal/'] as const,
      skipWhenSelector: '[role="dialog"][aria-modal="true"]',
    };
    const { rerender } = renderComponent(props.skipPathnamePrefixes, props.skipWhenSelector);
    try {
      // modal 打开:push 导航 + pathname 变化,但浮层已挂载 → 不滚动
      pushNavigate(
        () => rerender(
          <ScrollToTopOnNavigation
            skipPathnamePrefixes={props.skipPathnamePrefixes}
            skipWhenSelector={props.skipWhenSelector}
          />,
        ),
        '/v53/characters/%E5%A7%9C%E6%A2%A6',
      );
      expect(window.scrollTo).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }

    // 浮层关闭后的正常导航:滚回顶部
    pushNavigate(
      () => rerender(
        <ScrollToTopOnNavigation
          skipPathnamePrefixes={props.skipPathnamePrefixes}
          skipWhenSelector={props.skipWhenSelector}
        />,
      ),
      '/changelog',
    );
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('命中 skipPathnamePrefixes 的路径变化不滚动(modal 打开与关闭两个方向)', () => {
    const { rerender } = renderComponent(['/modal/']);

    // 打开 modal(push,length +1):背景滚动位置必须保持
    pushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // 关闭 modal(replace 回背景页):同样保持
    window.history.replaceState({}, '', '/v53');
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);
    expect(window.scrollTo).not.toHaveBeenCalled();

    // 关闭后的正常导航:滚回顶部
    pushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      '/changelog',
    );
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});
