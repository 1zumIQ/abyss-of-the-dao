/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { useWorkshopBrowserAuth } from '@/modules/shell/ui';

import WorkshopConsumerLayout from './(consumer)/layout';
import WorkshopLayout from './layout';

const lifecycle = vi.hoisted(() => ({
  bridgeMounted: vi.fn(),
  bridgeUnmounted: vi.fn(),
  previewMounted: vi.fn(),
  previewUnmounted: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  usePathname: () => '/workshop/configurations',
}));

vi.mock('@/modules/authoring/ui', () => ({
  WorkshopHistoryTracker: () => null,
}));

vi.mock('@/modules/local-preview/ui/session', async () => {
  const {
    useEffect: useReactEffect,
    useState: useReactState,
  } = await import('react');
  return {
    WorkshopTavernBridgeLifecycle: () => {
      useReactEffect(() => {
        lifecycle.bridgeMounted();
        return () => lifecycle.bridgeUnmounted();
      }, []);
      return <output data-testid="tavern-bridge">ready</output>;
    },
    WorkshopPreviewProvider: ({
      children,
    }: Readonly<{ children: ReactNode }>) => {
      const [cardName, setCardName] = useReactState('未加载');
      useReactEffect(() => {
        lifecycle.previewMounted();
        return () => lifecycle.previewUnmounted();
      }, []);
      return (
        <section aria-label="Tavern 角色预览">
          <button
            type="button"
            onClick={() => setCardName('《道渊》v5.2')}
          >
            读取 Tavern 角色
          </button>
          <output data-testid="card-name">{cardName}</output>
          {children}
        </section>
      );
    },
  };
});

vi.mock('@/modules/local-preview/ui/panel', () => ({
  WorkshopPreviewPanel: () => null,
}));

function sessionResponse(data: unknown): Response {
  return new Response(JSON.stringify({ schemaVersion: 2, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function AuthRevisionProbe() {
  const { snapshot } = useWorkshopBrowserAuth();
  return (
    <output data-testid="auth-revision">
      {snapshot.sessionRevision}
    </output>
  );
}

describe('Workshop root layout lifecycle', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    window.history.replaceState(null, '', '/workshop/configurations');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps the loaded Tavern preview and bridge alive when settings refreshes the session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sessionResponse({ authenticated: false }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <WorkshopLayout>
        <WorkshopConsumerLayout>
          <AuthRevisionProbe />
        </WorkshopConsumerLayout>
      </WorkshopLayout>,
    );

    expect(screen.getByTestId('auth-revision')).toHaveTextContent('0');
    fireEvent.click(screen.getByRole('button', {
      name: '读取 Tavern 角色',
    }));
    expect(screen.getByTestId('card-name')).toHaveTextContent('《道渊》v5.2');
    expect(screen.getByTestId('tavern-bridge')).toHaveTextContent('ready');

    const desktopNavigation = screen.getByRole('navigation', {
      name: 'Workshop 主导航',
    });
    fireEvent.click(within(desktopNavigation).getByRole('button', {
      name: '设置',
    }));

    expect(await screen.findByRole('button', {
      name: '使用 Discord 登录',
    })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/session',
      expect.objectContaining({
        credentials: 'include',
        cache: 'no-store',
      }),
    ));
    await waitFor(() => expect(screen.getByTestId('auth-revision'))
      .toHaveTextContent('1'));

    expect(screen.getByTestId('card-name')).toHaveTextContent('《道渊》v5.2');
    expect(screen.getByTestId('tavern-bridge')).toHaveTextContent('ready');
    expect(lifecycle.previewMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.previewUnmounted).not.toHaveBeenCalled();
    expect(lifecycle.bridgeMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.bridgeUnmounted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog'))
      .not.toBeInTheDocument());

    expect(screen.getByTestId('card-name')).toHaveTextContent('《道渊》v5.2');
    expect(screen.getByTestId('tavern-bridge')).toHaveTextContent('ready');
    expect(lifecycle.previewMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.previewUnmounted).not.toHaveBeenCalled();
    expect(lifecycle.bridgeMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.bridgeUnmounted).not.toHaveBeenCalled();
  });
});
