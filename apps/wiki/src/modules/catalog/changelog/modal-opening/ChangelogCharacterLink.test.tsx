import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CharacterPortraitImage } from '@/modules/catalog/character/ui';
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

const changelogPortrait = {
  url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/changelog-link.webp',
  width: 720,
  height: 1080,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
};

function renderChangelogLink(children: ReactNode = '林若悠') {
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
          href="/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
          as="/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
          portrait={changelogPortrait}
          label="正在打开 林若悠 详情"
        >
          {children}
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
    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );

    fireEvent.touchStart(link);
    fireEvent.focus(link);

    expect(document.head.querySelectorAll('[data-daoyuan-modal-prefetch="image"]')).toHaveLength(0);
    expect(prefetchMock).toHaveBeenCalledTimes(1);
  });

  it('opens through the route modal coordinator on click so the optimistic shell appears immediately', () => {
    renderChangelogLink();

    fireEvent.click(screen.getByRole('link', { name: '林若悠' }));

    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(screen.getByRole('dialog', { name: '正在打开 林若悠 详情' })).toBeInTheDocument();
    expect(JSON.parse(screen.getByLabelText('modal interaction').textContent ?? '{}')).toEqual({
      closeStrategy: 'history-first',
      hasResolveRoute: true,
    });
    expect(document.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute(
      'src',
      changelogPortrait.url,
    );
    expect(document.querySelector('.c-character-modal__media-blur-bg')).not.toBeInTheDocument();
    expect(document.querySelector('.c-loading-skeleton--modal-portrait')).toBeInTheDocument();
  });

  it('reuses a decoded changelog thumbnail while the original opens', async () => {
    const thumbnailUrl = '/_next/image?url=changelog-link.webp&w=256&q=75';
    const resolvedThumbnailUrl = new URL(thumbnailUrl, window.location.href).href;
    renderChangelogLink(
      <CharacterPortraitImage
        portrait={changelogPortrait}
        delivery="thumbnail"
        sizes="3.5rem"
        alt="林若悠"
      />,
    );
    const thumbnail = screen.getByRole('img', { name: '林若悠' });
    Object.defineProperty(thumbnail, 'currentSrc', {
      configurable: true,
      value: resolvedThumbnailUrl,
    });
    await act(async () => {
      fireEvent.load(thumbnail);
    });

    fireEvent.click(screen.getByRole('link', { name: '林若悠' }));

    expect(document.querySelector('.c-character-portrait-handoff__thumbnail')).toHaveAttribute(
      'src',
      resolvedThumbnailUrl,
    );
    expect(document.querySelector('.c-loading-skeleton--modal-portrait')).not.toBeInTheDocument();
  });
});
