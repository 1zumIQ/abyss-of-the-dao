/** @vitest-environment jsdom */

import { accountSettingsMessages } from '@daoyuan/ui/messages';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { useToast } from '@daoyuan/ui/toast';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import WorkshopConsumerLayout from './(consumer)/layout';
import WorkshopLayout from './layout';

const lifecycle = vi.hoisted(() => ({
  previewMounted: vi.fn(),
  previewUnmounted: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  usePathname: () => '/workshop/configurations',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@daoyuan/workshop-client/shell/WorkshopHistoryTracker', () => ({
  WorkshopHistoryTracker: () => null,
}));

vi.mock(
  '@/app/workshop/[locale]/(site)/(consumer)/_components/WorkshopPreviewProvider',
  async () => {
    const {
      useEffect: useReactEffect,
      useState: useReactState,
    } = await import('react');
    return {
      WorkshopPreviewProvider: ({
        children,
      }: Readonly<{ children: ReactNode }>) => {
        const [cardName, setCardName] = useReactState('Not loaded');
        useReactEffect(() => {
          lifecycle.previewMounted();
          return () => lifecycle.previewUnmounted();
        }, []);
        return (
          <section aria-label="Tavern character preview">
            <button
              type="button"
              onClick={() => setCardName('《道渊》v5.2')}
            >
              Read Tavern character
            </button>
            <output aria-label="Card name">{cardName}</output>
            {children}
          </section>
        );
      },
    };
  },
);

vi.mock('@daoyuan/previewer/workshop/panel/PreviewPanel', () => ({
  PreviewPanel: () => null,
}));

vi.mock('@/app/workshop/[locale]/(site)/(consumer)/_components/RegistryActionsProvider', () => ({
  RegistryActionsProvider: ({ children }: Readonly<{ children: ReactNode }>) => children,
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider',
  () => ({
    WorkshopConsumerRegistryProvider: ({
      children,
    }: Readonly<{ children: ReactNode }>) => children,
  }),
);

function sessionResponse(data: unknown): Response {
  return new Response(JSON.stringify({ schemaVersion: 2, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function AuthRevisionProbe() {
  const { snapshot } = useWorkshopBrowserAuth();
  return (
    <output aria-label="Auth revision">
      {snapshot.sessionRevision}
    </output>
  );
}

function ToastProbe() {
  const { showToast } = useToast();
  return <button type="button" onClick={() => showToast('Saved to favorites')}>Notify</button>;
}

// The settings dialog hides the page behind it from the accessibility tree while it is open.
const cardName = () => screen.getByRole('status', { name: 'Card name', hidden: true });
const authRevision = () => screen.getByRole('status', { name: 'Auth revision', hidden: true });

describe('Workshop root layout lifecycle', () => {
  // Settings load this chunk on first open; its first transform can outlast a query's timeout.
  beforeAll(() => import('@daoyuan/workshop-client/shell/WorkshopAccountSettingsDialog'));

  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    window.history.replaceState(null, '', '/workshop/configurations');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('shows a toast a page raises', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sessionResponse({ authenticated: false })));
    render(<NuqsTestingAdapter><WorkshopLayout><ToastProbe /></WorkshopLayout></NuqsTestingAdapter>);

    fireEvent.click(screen.getByRole('button', { name: 'Notify' }));

    // Base UI also mirrors the toast into a live region.
    expect((await screen.findAllByText('Saved to favorites')).length).toBeGreaterThan(0);
  });

  it('keeps the loaded local preview alive when settings refreshes the session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sessionResponse({ authenticated: false }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <NuqsTestingAdapter><WorkshopLayout>
        <WorkshopConsumerLayout>
          <AuthRevisionProbe />
        </WorkshopConsumerLayout>
      </WorkshopLayout></NuqsTestingAdapter>,
    );

    expect(authRevision()).toHaveTextContent('0');
    fireEvent.click(screen.getByRole('button', {
      name: 'Read Tavern character',
    }));
    expect(cardName()).toHaveTextContent('《道渊》v5.2');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', {
        name: translate(workshopShellMessages, 'en', 'workshopheader.settings'),
      }));
    });

    expect(await screen.findByRole('button', {
      name: translate(accountSettingsMessages, 'en', 'signIn', { provider: 'Discord' }),
    })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/session',
      expect.objectContaining({
        credentials: 'include',
        cache: 'no-store',
      }),
    ));
    await waitFor(() => expect(authRevision()).toHaveTextContent('1'));

    expect(cardName()).toHaveTextContent('《道渊》v5.2');
    expect(lifecycle.previewMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.previewUnmounted).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: translate(uiMessages, 'en', 'close') }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog'))
      .not.toBeInTheDocument());

    expect(cardName()).toHaveTextContent('《道渊》v5.2');
    expect(lifecycle.previewMounted).toHaveBeenCalledTimes(1);
    expect(lifecycle.previewUnmounted).not.toHaveBeenCalled();
  });
});
