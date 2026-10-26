// @vitest-environment jsdom

import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScrollToTopOnNavigation } from './scroll-to-top-on-navigation';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v53'));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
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

/** Simulate a Next push: increment history length and change the pathname. */
function pushNavigate(rerender: () => void, nextPathname: string) {
  window.history.pushState({}, '', nextPathname);
  mockUsePathname.mockReturnValue(nextPathname);
  rerender();
}

/** Simulate Navigation API history: push truncates forward entries; traversal changes the current index; replace preserves the entry key. */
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

/** Simulate a Next push with synchronized History and Navigation APIs. */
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

// jsdom has no Navigation API; remove the injected fake and length override after
// each test to keep subsequent cases on the correct branch.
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

  it('scrolls instantly after a push changes the pathname and history length', () => {
    const { rerender } = renderComponent();

    pushNavigate(() => rerender(<ScrollToTopOnNavigation />), '/changelog');

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('preserves scroll on first render and unchanged paths', () => {
    const { rerender } = renderComponent();

    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('leaves traversal scroll restoration to Next.js', () => {
    const { rerender } = renderComponent();

    mockUsePathname.mockReturnValue('/v52');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('preserves scroll after a replace with unchanged history length', () => {
    const { rerender } = renderComponent();

    window.history.replaceState({}, '', '/changelog');
    mockUsePathname.mockReturnValue('/changelog');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('does not mistake traversal after a hash anchor for a push', () => {
    const { rerender } = renderComponent();

    // A changelog anchor increments history length without changing the pathname.
    window.history.pushState({}, '', '/changelog#version-5.2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    // Cross-page traversal changes the pathname with the same length; keep scroll.
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('preserves background scroll while a route modal is open', () => {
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
      // A modal push changes the path while the dialog is mounted; keep background scroll.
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

    // Ordinary navigation after closing the dialog scrolls to the top.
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

  it('preserves scroll for skipped path prefixes in both modal directions', () => {
    const { rerender } = renderComponent(['/modal/']);

    // Opening a modal pushes an entry and preserves background scroll.
    pushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Closing the modal replaces the background entry and preserves scroll.
    window.history.replaceState({}, '', '/v53');
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Ordinary navigation after closing the modal scrolls to the top.
    pushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      '/changelog',
    );
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});

describe('when the Navigation API is available', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    mockUsePathname.mockReturnValue('/v53');
  });

  it('scrolls instantly when a push creates a new entry', () => {
    const navigation = installFakeNavigation(['k1']);
    const { rerender } = renderComponent();

    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k2');

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('leaves existing-entry traversal restoration to Next.js', () => {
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

  it('preserves scroll when replace keeps the current entry', () => {
    const navigation = installFakeNavigation(['k1']);
    const { rerender } = renderComponent(['/modal/']);

    // A modal push matches a skipped prefix and records the new entry key.
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
      'k2',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Closing the modal replaces the background entry with the same key; keep scroll.
    window.history.replaceState({}, '', '/v53');
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls after modal closure and navigation with unchanged history length', () => {
    const navigation = installFakeNavigation(['k1']);
    // In a browser, opening a modal, traversing back, and pushing a page can leave
    // history length unchanged. jsdom does not truncate forward history; override
    // length to prove entry identity detects the push when a length-only check cannot.
    Object.defineProperty(window.history, 'length', { configurable: true, value: 2 });
    const { rerender } = renderComponent(['/modal/']);

    // A modal push matches the skipped prefix; preserve scroll.
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/modal/v53/characters/%E5%A7%9C%E6%A2%A6',
      'k2',
    );
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Traversing back after closing the modal restores the background; preserve scroll.
    navigation.back();
    mockUsePathname.mockReturnValue('/v53');
    rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />);
    expect(window.scrollTo).not.toHaveBeenCalled();

    // A changelog push truncates forward history and leaves history length unchanged,
    // but its unseen entry key still requires scrolling to the top.
    navigationPushNavigate(
      () => rerender(<ScrollToTopOnNavigation skipPathnamePrefixes={['/modal/']} />),
      navigation,
      '/changelog',
      'k3',
    );
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('scrolls after a push truncates forward history', () => {
    const navigation = installFakeNavigation(['k1']);
    // The first push adds one entry; after traversal, another push truncates forward
    // history without changing length. jsdom needs a mutable length override to model
    // this sequence and expose the previous length-only detection gap.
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

    // Pushing the same destination with a new key still scrolls to the top.
    navigationPushNavigate(() => rerender(<ScrollToTopOnNavigation />), navigation, '/changelog', 'k3');
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
  });
});
