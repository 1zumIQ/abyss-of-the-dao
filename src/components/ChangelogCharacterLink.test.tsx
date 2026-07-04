import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ModalInteractionProvider, useModalInteraction } from './ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from './RouteModalCoordinator';
import { ChangelogCharacterLink } from './ChangelogCharacterLink';
import { resetPrefetchedRoutes } from '../navigation/prefetch';

const pushMock = jest.fn();
const replaceMock = jest.fn();
const prefetchMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    prefetch: prefetchMock,
  }),
}));

jest.mock('next/link', () => {
  const React = jest.requireActual<typeof import('react')>('react');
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
  return <output aria-label="modal interaction">{state.closeStrategy ?? 'unset'}</output>;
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
          imageThumb="https://cdn.example.com/lin.thumb.webp"
          imageThumbSize={{ width: 720, height: 1080 }}
          label="正在打开 林若悠 详情"
        >
          林若悠
        </ChangelogCharacterLink>
      </RouteModalCoordinatorProvider>
    </ModalInteractionProvider>,
  );
}

describe('ChangelogCharacterLink', () => {
  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    prefetchMock.mockClear();
    resetPrefetchedRoutes();
    document.head.innerHTML = '';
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
    expect(screen.getByLabelText('modal interaction')).toHaveTextContent('history-first');
    expect(document.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute(
      'src',
      'https://cdn.example.com/lin.thumb.webp',
    );
  });
});
