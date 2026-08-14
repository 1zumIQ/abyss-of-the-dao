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

/**
 * 模拟浏览器 Navigation API 的会话历史:push 截断 forward 链并追加新条目,
 * 回退/前进只移动当前条目位置,replace 保持当前条目(key 不变)。
 */
function createFakeNavigation(initialKeys: readonly string[] = []) {
  const entries = initialKeys.map((key, index) => ({ key, url: `/seed-${index}` }));
  let currentIndex = entries.length - 1;
  return {
    get currentEntry() {
      return entries[currentIndex] ? { key: entries[currentIndex].key } : null;
    },
    entries: () => entries.map((entry) => ({ key: entry.key })),
    push(key: string, url: string) {
      entries.splice(currentIndex + 1);
      entries.push({ key, url });
      currentIndex = entries.length - 1;
    },
    back() {
      if (currentIndex > 0) currentIndex -= 1;
    },
    forward() {
      if (currentIndex < entries.length - 1) currentIndex += 1;
    },
  };
}

type FakeNavigation = ReturnType<typeof createFakeNavigation>;

function installFakeNavigation(initialKeys: readonly string[] = []): FakeNavigation {
  const navigation = createFakeNavigation(initialKeys);
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: navigation,
  });
  return navigation;
}

/** 模拟一次 Next push 导航(history.pushState 与 Navigation API 同步更新)。 */
function navigationPushNavigate(
  rerender: () => void,
  navigation: FakeNavigation,
  nextPathname: string,
  nextKey: string,
) {
  window.history.pushState({}, '', nextPathname);
  navigation.push(nextKey, nextPathname);
  mockUsePathname.mockReturnValue(nextPathname);
  rerender();
}

// jsdom 无 Navigation API,测试注入的 fake(与 length 影子属性)必须在每个
// 用例后移除,否则后续用例会走错误的分支。
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as { navigation?: unknown }).navigation;
  delete (window.history as unknown as { length?: unknown }).length;
});

describe('ScrollToTopOnNavigation', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    mockUsePathname.mockReturnValue('/v53');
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

describe('Navigation API 可用时(现代浏览器)', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    mockUsePathname.mockReturnValue('/v53');
  });

  it('push 创建新条目 → 以 instant 行为滚回顶部', () => {
    const navigation = installFakeNavigation(['k1']);
    const { rerender } = renderComponent();

    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k2');

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('回退/前进回到既有条目 → 不滚动,恢复交给 Next.js', () => {
    const navigation = installFakeNavigation(['k1']);
    const { rerender } = renderComponent();

    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k2');
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    navigation.back();
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation />);
    navigation.forward();
    mockUsePathname.mockReturnValue('/changelog');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
  });

  it('replace 保持当前条目 → 不滚动(modal 关闭)', () => {
    const navigation = installFakeNavigation(['k1']);
    const { rerender } = renderComponent(['/modal/']);

    // 打开 modal:push 命中跳过前缀 → 不滚动;新条目 key 已被记录
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
      'k2',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // 关闭 modal:replace 回背景页,条目 key 不变 → 不滚动
    window.history.replaceState({}, '', '/v53');
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('回归:打开并关闭 modal 后再切换页面 → 滚回顶部(history.length 持平不再误判)', () => {
    const navigation = installFakeNavigation(['k1']);
    // 真实浏览器中"打开 modal(push)→ 关闭(回退)→ 切页(push)"会让
    // history.length 持平;jsdom 的 history 不实现 forward 截断,固定
    // length 模拟该场景,确保旧实现(仅凭长度变化判定)无法识别这次 push。
    Object.defineProperty(window.history, 'length', { configurable: true, value: 2 });
    const { rerender } = renderComponent(['/modal/']);

    // 打开 modal:push,命中跳过前缀 → 不滚动
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
      'k2',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // 关闭 modal:回退(历史遍历)恢复背景页 → 不滚动
    navigation.back();
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);
    expect(window.scrollTo).not.toHaveBeenCalled();

    // 切换到 changelog:push 截断 forward 链,history.length 持平,
    // 但新条目 key 从未见过 → 滚回顶部
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/changelog',
      'k3',
    );
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('回归:回退一次后再次 push(截断 1 条 forward)→ 滚回顶部', () => {
    const navigation = installFakeNavigation(['k1']);
    // 真实浏览器:首次 push 使长度 +1,回退后 forward 残留 1 条,再次 push
    // 截断 forward 使长度持平;jsdom 的 history 不实现截断,用可变影子
    // length 模拟该序列,确保旧实现(仅凭长度变化判定)无法识别第二次 push。
    let historyLength = 2;
    Object.defineProperty(window.history, 'length', {
      configurable: true,
      get: () => historyLength,
    });
    const { rerender } = renderComponent();

    historyLength = 3;
    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k2');
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    navigation.back();
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation />);
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    // 再次 push 同一目标:length 持平,但条目 key 是新的 → 仍应滚顶
    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k3');
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
  });
});
