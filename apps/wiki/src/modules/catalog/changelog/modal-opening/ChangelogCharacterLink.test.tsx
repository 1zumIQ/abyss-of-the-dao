import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ModalInteractionProvider,
  resetPrefetchedRoutes,
  useModalInteraction,
} from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider';
import { ChangelogCharacterLink } from './ChangelogCharacterLink';

const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    prefetch: prefetchMock,
  }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  type MockLinkProps = {
    href: string;
    as?: string;
    prefetch?: boolean | null;
    onNavigate?: unknown;
    scroll?: unknown;
    children?: ReactNode;
  };
  const MockLink = React.forwardRef<HTMLAnchorElement, MockLinkProps>(function MockLink({
    href,
    as: displayHref,
    prefetch,
    onNavigate: _onNavigate,
    scroll: _scroll,
    children,
    ...props
  }, ref) {
    return React.createElement('a', {
      ref,
      href: displayHref ?? href,
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children);
  });

  return {
    __esModule: true,
    default: MockLink,
  };
});

function ModalInteractionSnapshot() {
  const { state } = useModalInteraction();
  return (
    <output aria-label="modal interaction">
      {JSON.stringify({
        closeStrategy: state.closeStrategy,
        hasResolveRoute: typeof state.resolveRoute === 'function',
      })}
    </output>
  );
}

function renderChangelogLink() {
  render(
    <ModalInteractionProvider
      initialState={{
        variant: 'changelog',
        closeToPath: '/changelog',
      }}
    >
      <RouteModalCoordinatorProvider>
        <ModalInteractionSnapshot />
        <ChangelogCharacterLink
          href="/changelog/(..)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
          as="/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
          portrait={{
            url: 'https://cdn.example.com/lin.webp',
            width: 720,
            height: 1080,
            blurDataURL: 'data:image/webp;base64,UklGRg==',
          }}
          label="正在打开 林若悠 详情"
        >
          林若悠
        </ChangelogCharacterLink>
      </RouteModalCoordinatorProvider>
    </ModalInteractionProvider>,
  );
}

describe('ChangelogCharacterLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    prefetchMock.mockClear();
    resetPrefetchedRoutes();
    document.head.innerHTML = '';
  });

  it('waits for user intent before enabling route prefetch without preloading an image', () => {
    const intersectionObserverMock = vi.fn();
    vi.stubGlobal('IntersectionObserver', intersectionObserverMock);
    renderChangelogLink();

    const link = screen.getByRole('link', { name: '林若悠' });
    expect(intersectionObserverMock).not.toHaveBeenCalled();
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(document.head.querySelector('[data-daoyuan-modal-prefetch="image"]')).toBeNull();
    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(link);

    expect(link).toHaveAttribute('data-prefetch', 'null');
    expect(document.head.querySelector('[data-daoyuan-modal-prefetch="image"]')).toBeNull();
    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.touchStart(link);
    fireEvent.focus(link);

    expect(document.head.querySelectorAll('[data-daoyuan-modal-prefetch="image"]')).toHaveLength(0);
  });

  it('opens through the route modal coordinator on click so the optimistic shell appears immediately', () => {
    renderChangelogLink();

    fireEvent.click(screen.getByRole('link', { name: '林若悠' }));

    expect(pushMock).toHaveBeenCalledWith(
      '/changelog/(..)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
    expect(prefetchMock).toHaveBeenCalledWith(
      '/changelog/(..)v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(screen.getByRole('dialog', { name: '正在打开 林若悠 详情' })).toBeInTheDocument();
    expect(JSON.parse(screen.getByLabelText('modal interaction').textContent ?? '{}')).toEqual({
      closeStrategy: 'history-first',
      hasResolveRoute: true,
    });
    expect(document.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute(
      'src',
      'https://cdn.example.com/lin.webp',
    );
    expect(document.querySelector('.c-character-modal__media-blur-bg')).toHaveStyle({
      backgroundImage: 'url("data:image/webp;base64,UklGRg==")',
    });
  });
});
