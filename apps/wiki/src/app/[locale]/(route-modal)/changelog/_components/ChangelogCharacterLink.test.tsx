import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { TestImageAdapterProvider } from '@/shared/testing/catalog-image-adapter';
import { ModalInteractionProvider, useModalInteractionSelector } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';
import { ChangelogCharacterLink } from "./ChangelogCharacterLink";

const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    prefetch: prefetchMock,
  }),
}); });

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
    prefetch: _prefetch,
    onNavigate: _onNavigate,
    scroll: _scroll,
    children,
    ...props
  }, ref) {
    return React.createElement('a', {
      ref,
      href: displayHref ?? href,
      ...props,
    }, children);
  });

  return {
    __esModule: true,
    default: MockLink,
  };
});

function ModalInteractionSnapshot() {
  const state = useModalInteractionSelector((current) => current);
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

type ThumbnailImageProps = ComponentProps<ReturnType<typeof useImageComponents>['ThumbnailImage']>;

function ThumbnailImage(props: ThumbnailImageProps) {
  const { ThumbnailImage: ProviderThumbnailImage } = useImageComponents();
  return <ProviderThumbnailImage {...props} />;
}

function renderChangelogLink(children: ReactNode = '林若悠') {
  render(
    <TestImageAdapterProvider>
      <ModalInteractionProvider
        initialState={{
          variant: 'changelog',
          closeToPath: '/changelog',
        }}
      >
        <RouteModalCoordinatorStateProvider>
          <ModalInteractionSnapshot />
          <ChangelogCharacterLink
            href="/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
            as="/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0"
            portrait={changelogPortrait}
            targetName="林若悠"
          >
            {children}
          </ChangelogCharacterLink>
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>
    </TestImageAdapterProvider>,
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
    document.head.innerHTML = '';
  });

  it('prefetches the hidden modal route on intent without preloading an image', () => {
    renderChangelogLink();

    const link = screen.getByRole('link', { name: '林若悠' });

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(link);

    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full' },
    );

    expect(document.head.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(0);
  });

  it('opens through the route modal coordinator without starting a redundant click-time prefetch', () => {
    renderChangelogLink();

    fireEvent.click(screen.getByRole('link', { name: '林若悠' }));

    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
    expect(prefetchMock).not.toHaveBeenCalled();
    expect(JSON.parse(screen.getByLabelText('modal interaction').textContent ?? '{}')).toEqual({
      closeStrategy: 'history-first',
      hasResolveRoute: true,
    });
    expect(within(screen.getByRole('dialog')).getAllByAltText('').map((image) => image.getAttribute('src')))
      .toContain(changelogPortrait.url);
    expect(screen.getByRole('dialog', { name: "Opening 林若悠 details" }))
      .toHaveAttribute('aria-busy', 'true');
  });

  it('hands the decoded list thumbnail to the modal progressive lifecycle', async () => {
    renderChangelogLink(
      <ThumbnailImage
        source={changelogPortrait}
        sizes="3.5rem"
        alt="林若悠"
      />,
    );
    const listThumbnail = screen.getByRole('img', { name: '林若悠' }) as HTMLImageElement;
    const decodedThumbnailUrl = '/_next/image?url=changelog-link.webp&w=256&q=75';
    Object.defineProperties(listThumbnail, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 256 },
      currentSrc: { configurable: true, value: decodedThumbnailUrl },
    });
    await act(async () => {
      fireEvent.load(listThumbnail);
    });

    fireEvent.click(screen.getByRole('link', { name: '林若悠' }));

    const modalThumbnail = within(screen.getByRole('dialog')).getAllByAltText('').find((image) => (
      image.getAttribute('src') === decodedThumbnailUrl
    ));
    expect(modalThumbnail).toHaveAttribute('src', decodedThumbnailUrl);
  });
});
