import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { ShareLandingPayload } from '@daoyuan/sharing/domain';
import { MODAL_ROUTE_NAVIGATION_OPTIONS } from './route-path';
import { ModalInteractionProvider, useModalInteractionSelector } from './ModalInteractionProvider';
import { consumeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';
import { ShareLandingInteractionInitializer } from '@/features/modal/share-landing/ShareLandingInteractionInitializer';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';
import type { ModalSurfaceRouteAdapter } from '@/features/modal/navigation/route-types';
import { useModalRouteSession } from "./useModalRouteSession";
import {
  RouteModalCoordinatorStateProvider,
  useRouteModalActions,
  useRouteModalOpeningState,
} from "./RouteModalCoordinator";
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';
import {
  isModalNavigationPendingStale,
  MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
  readModalCloseToPath,
  readModalNavigationPendingPath,
  readModalNavigationState,
} from "./modal-history";
import {
  MODAL_NAVIGATION_DEPTH_STORAGE_KEY,
  MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY,
  MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY,
  MODAL_NAVIGATION_SESSION_STORAGE_KEY,
  mockHistoryLength,
  readModalNavigationSessionPath,
  readStoredScalar,
  setModalNavigationPending,
} from '@/shared/testing/modal-navigation-storage';

const backMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
}); });

function currentLinPath() {
  return '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
}

function currentQiaoPath() {
  return '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';
}

function currentQiaoModalPath() {
  return `/modal${currentQiaoPath()}`;
}

function createEmbedRouteAdapter(
  onClose: () => void = vi.fn(),
): ModalSurfaceRouteAdapter {
  return {
    resolveRoute: (path) => {
      const displayPath = (path.startsWith('/embed/') ? path : `/embed${path}`) as import('next').Route;
      const href = new URL(displayPath, 'https://daoyuan.local').pathname as import('next').Route;
      return { href, displayPath };
    },
    onClose,
  };
}

function setModalNavigationSession(depth: number, currentPath: string) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify({
    schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
    data: {
      currentPath,
      pathStack: depth > 0 ? [currentLinPath(), currentPath] : [currentPath],
    },
  }));
}

function setLegacyModalNavigationSession(depth: number, currentPath: string) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, currentPath);
}

function waitForAnimationFrame() {
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

type SessionProbeProps = {
  version?: VersionKey;
  canonicalPath?: import('next').Route;
  variant?: 'gallery' | 'changelog';
  backgroundSearch?: string;
  closeToPath?: import('next').Route;
  closeStrategy?: 'history-first';
  characterSequenceVersion?: VersionKey;
  shareLanding?: ShareLandingPayload;
  routeAdapter?: ModalSurfaceRouteAdapter;
  onBeforeClose?: () => void;
  onBeforeReplace?: () => void;
  onTransitionReplace?: () => void;
  completeOpeningWhenMounted?: boolean;
  syncDisplayPath?: boolean;
  renderPendingDialog?: boolean;
  /** What the push and replace buttons open instead of 乔梦玉. */
  linkedPath?: string;
};

function SessionProbe({
  version = 'v51',
  canonicalPath = currentLinPath() as import('next').Route,
  routeAdapter,
  onBeforeClose,
  onBeforeReplace,
  onTransitionReplace,
  completeOpeningWhenMounted,
  syncDisplayPath,
  renderPendingDialog,
  linkedPath = currentQiaoPath(),
}: SessionProbeProps) {
  const modalInteraction = useModalInteractionSelector((current) => current);
  const session = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
    onBeforeClose,
    onBeforeReplace,
    completeOpeningWhenMounted,
    syncDisplayPath,
  });

  return (
    <div>
      <output aria-label="depth">{session.modalNavigationDepth}</output>
      <output aria-label="href">{session.modalRouteTarget.href}</output>
      <output aria-label="display">{session.modalRouteTarget.displayPath ?? ''}</output>
      {renderPendingDialog ? (
        <div role="dialog" aria-label="mounted pending route" aria-busy="true" />
      ) : null}
      <button type="button" onClick={() => session.pushLinkedModalRoute(linkedPath)}>push qiao</button>
      <button type="button" onClick={() => session.replaceModalRoute(linkedPath)}>replace qiao</button>
      <button
        type="button"
        onClick={() => session.replaceModalRoute(currentQiaoPath(), {
          transition: (navigate) => {
            onTransitionReplace?.();
            navigate();
          },
        })}
      >
        transition replace qiao
      </button>
      <button type="button" onClick={session.goBackToPreviousModalTarget}>linked back</button>
      <button type="button" onClick={session.closeModal}>close modal</button>
      <output aria-label="share landing">{modalInteraction.shareLanding?.name ?? ''}</output>
    </div>
  );
}

function OpeningHandoffProbe({
  backgroundPath = '/v51' as import('next').Route,
}: {
  backgroundPath?: import('next').Route;
} = {}) {
  const [stage, setStage] = useState<'idle' | 'pending' | 'ready'>('idle');
  const { openRouteModal } = useRouteModalActions();
  const opening = useRouteModalOpeningState();

  return (
    <div>
      <output aria-label="opening handoff">{opening ? 'opening' : 'closed'}</output>
      <button
        type="button"
        onClick={() => {
          const href = currentLinPath() as import('next').Route;
          openRouteModal({
            targetRoute: { href, displayPath: href },
            portrait: undefined,
            backgroundPath,
            context: {},
          });
          setStage('pending');
        }}
      >
        open pending route
      </button>
      <button type="button" onClick={() => setStage('ready')}>mount ready route</button>
      <button type="button" onClick={() => setStage('idle')}>unmount route</button>
      {stage !== 'idle' ? (
        <SessionProbe
          completeOpeningWhenMounted={stage === 'ready'}
          renderPendingDialog={stage === 'pending'}
        />
      ) : null}
    </div>
  );
}

function renderSessionProbe(props: SessionProbeProps = {}) {
  const resolveRoute = resolveRootSlotModalRoute;

  return render(
    <ModalInteractionProvider
      initialState={{
        variant: props.variant ?? 'gallery',
        backgroundSearch: props.backgroundSearch,
        closeToPath: props.closeToPath,
        closeStrategy: props.closeStrategy,
        characterSequenceVersion: props.characterSequenceVersion,
        characterSequenceEntries: [],
        shareLanding: props.shareLanding,
        resolveRoute,
      }}
    >
      {props.shareLanding && props.closeToPath ? (
        <ShareLandingInteractionInitializer state={{
          closeToPath: props.closeToPath,
          characterSequenceVersion: props.characterSequenceVersion ?? props.version ?? 'v51',
          characterSequenceEntries: [],
          shareLanding: props.shareLanding,
        }} />
      ) : null}
      <SessionProbe {...props} />
    </ModalInteractionProvider>,
  );
}

describe('useModalRouteSession', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, '', currentLinPath());
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
  });

  it.each([
    { phase: 'loading', completeOpeningWhenMounted: false },
    { phase: 'failed', completeOpeningWhenMounted: true },
  ])('retains portrait display state while a $phase route has no resolved portrait path', async ({ completeOpeningWhenMounted }) => {
    window.history.replaceState({}, '', `${currentLinPath()}?portrait=male`);
    renderSessionProbe({ syncDisplayPath: false, completeOpeningWhenMounted });

    await act(async () => {
      await waitForAnimationFrame();
      await waitForAnimationFrame();
    });

    expect(window.location.pathname).toBe(currentLinPath());
    expect(window.location.search).toBe('?portrait=male');
  });

  it.each(['unmounted', 'superseded'] as const)('cancels a queued display projection when its route is %s', async (lifecycle) => {
    const view = renderSessionProbe({
      canonicalPath: `${currentLinPath()}?portrait=female` as import('next').Route,
    });
    if (lifecycle === 'unmounted') {
      view.unmount();
    } else {
      view.rerender(
        <ModalInteractionProvider>
          <SessionProbe syncDisplayPath={false} />
        </ModalInteractionProvider>,
      );
    }
    window.history.replaceState({}, '', `${currentLinPath()}?portrait=male`);

    await act(async () => {
      await waitForAnimationFrame();
      await waitForAnimationFrame();
    });

    expect(window.location.pathname).toBe(currentLinPath());
    expect(window.location.search).toBe('?portrait=male');
  });

  it('projects a ready portrait display path by default', async () => {
    renderSessionProbe({
      canonicalPath: `${currentLinPath()}?portrait=male` as import('next').Route,
    });

    await act(async () => { await waitForAnimationFrame(); });

    expect(window.location.pathname).toBe(currentLinPath());
    expect(window.location.search).toBe('?portrait=male');
  });

  it('retains the opening handoff for a pending route and completes it for the ready route', async () => {
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <OpeningHandoffProbe />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));
    expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('opening');

    fireEvent.click(screen.getByRole('button', { name: 'mount ready route' }));
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('closed');
    });
  });

  it('keeps opening data without stacking its optimistic shell over a mounted pending route', async () => {
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <OpeningHandoffProbe />
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));

    expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('opening');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'mounted pending route' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('cancels a mounted pending opening without reviving its optimistic shell after unmount', async () => {
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <OpeningHandoffProbe />
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));
    expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('opening');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'mounted pending route' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
    expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('closed');
    expect(replaceMock).toHaveBeenCalledWith('/v51', MODAL_ROUTE_NAVIGATION_OPTIONS);

    fireEvent.click(screen.getByRole('button', { name: 'unmount route' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('closed');
    });
    await act(async () => {
      await waitForAnimationFrame();
      await waitForAnimationFrame();
    });
  });

  it('does not leak a cancelled changelog close target into the next Gallery modal', async () => {
    const changelogOpening = render(
      <ModalInteractionProvider
        initialState={{
          variant: 'changelog',
          closeToPath: '/changelog',
          characterSequenceEntries: [],
          resolveRoute: resolveRootSlotModalRoute,
        }}
      >
        <RouteModalCoordinatorStateProvider>
          <OpeningHandoffProbe backgroundPath="/changelog" />
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));
    await waitFor(() => {
      expect(readModalCloseToPath()).toBe('/changelog');
    });
    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/changelog', MODAL_ROUTE_NAVIGATION_OPTIONS);
    changelogOpening.unmount();

    replaceMock.mockClear();
    const restoreHistoryLength = mockHistoryLength(1);
    try {
      renderSessionProbe();
      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(replaceMock).toHaveBeenCalledWith('/v51');
      expect(replaceMock).not.toHaveBeenCalledWith('/changelog');
    } finally {
      restoreHistoryLength();
    }
  });

  it('closes to the current Gallery after browser Back left a Changelog modal', () => {
    const previous = renderSessionProbe({ variant: 'changelog', closeToPath: '/changelog', closeStrategy: 'history-first' });
    // Browser Back unmounts the modal without calling its close action.
    previous.unmount();
    window.history.replaceState({}, '', '/zh/v51?sort=ranked');
    const restoreHistoryLength = mockHistoryLength(3);
    try {
      render(
        <ModalInteractionProvider>
          <RouteModalCoordinatorStateProvider>
            <OpeningHandoffProbe backgroundPath="/v51?sort=ranked" />
          </RouteModalCoordinatorStateProvider>
        </ModalInteractionProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));
      window.history.replaceState({}, '', currentLinPath());
      fireEvent.click(screen.getByRole('button', { name: 'mount ready route' }));
      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).toHaveBeenCalledOnce();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('drops invalid legacy stack entries while normalizing flat sessions', () => {
    window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify({
      currentPath: currentQiaoPath(),
      pathStack: [currentLinPath(), 42, currentQiaoPath()],
      futureLegacyField: true,
    }));
    expect(readModalNavigationState().session).toEqual({
      currentPath: currentQiaoPath(),
      pathStack: [currentLinPath(), currentQiaoPath()],
    });
    expect(JSON.parse(
      window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY) ?? 'null',
    )).toEqual({
      schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
      data: {
        currentPath: currentQiaoPath(),
        pathStack: [currentLinPath(), currentQiaoPath()],
      },
    });
  });

  it('strips additive fields from current sessions', () => {
    window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, '1');
    window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify({
      schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
      data: {
        currentPath: currentQiaoPath(),
        pathStack: [currentLinPath(), currentQiaoPath()],
        futureDataField: true,
      },
      futureEnvelopeField: true,
    }));
    expect(readModalNavigationState()).toEqual({
      depth: 1,
      session: {
        currentPath: currentQiaoPath(),
        pathStack: [currentLinPath(), currentQiaoPath()],
      },
    });
  });

  it('fails soft on malformed scalar depth, pending timestamp, and route paths', () => {
    window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, '1-trailing');
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, 'not-a-route');
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, '123-trailing');
    window.sessionStorage.setItem('daoyuan_modal_close_to_path', 'https://example.test');

    expect(readModalNavigationState().depth).toBe(0);
    expect(readModalNavigationPendingPath()).toBeNull();
    expect(isModalNavigationPendingStale()).toBe(true);
    expect(readModalCloseToPath()).toBeUndefined();
  });

  it('accepts fresh pending linked navigation on canonical remount', async () => {
    const firstRender = renderSessionProbe();

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(pushMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_ROUTE_NAVIGATION_OPTIONS);
    expect(JSON.parse(
      window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY) ?? 'null',
    )).toEqual({ schemaVersion: 1, data: 1 });
    expect(JSON.parse(
      window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY) ?? 'null',
    )).toEqual({
      schemaVersion: MODAL_NAVIGATION_SESSION_SCHEMA_VERSION,
      data: {
        currentPath: currentQiaoPath(),
        pathStack: [currentLinPath(), currentQiaoPath()],
      },
    });
    expect(JSON.parse(
      window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY) ?? 'null',
    )).toEqual({ schemaVersion: 1, data: currentQiaoPath() });

    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });

    await waitFor(() => {
      expect(screen.getByLabelText('depth')).toHaveTextContent('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });
  });

  describe('with a portrait chosen, which the display path keeps in its query', () => {
    const qiaoFemale = `${currentQiaoPath()}?portrait=female`;
    const suPath = '/v51/characters/%E8%8B%8F%E8%BE%B0';
    const suFemale = `${suPath}?portrait=female`;

    /** Follows a link from 林若悠 to 乔梦玉 and on to 苏辰, each committing before the next. */
    async function openTwoLinkedCharacters() {
      const first = renderSessionProbe({ linkedPath: qiaoFemale });
      fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));
      first.unmount();
      window.history.replaceState({}, '', qiaoFemale);
      const second = renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route, linkedPath: suFemale });
      await waitFor(() => expect(screen.getByLabelText('depth')).toHaveTextContent('1'));
      fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));
      second.unmount();
      window.history.replaceState({}, '', suFemale);
    }

    it('keeps every linked page, so Back returns through them one by one', async () => {
      await openTwoLinkedCharacters();
      const third = renderSessionProbe({ canonicalPath: suPath as import('next').Route });
      await waitFor(() => expect(screen.getByLabelText('depth')).toHaveTextContent('2'));
      expect(readModalNavigationState().session?.pathStack).toEqual([currentLinPath(), qiaoFemale, suFemale]);

      fireEvent.click(screen.getByRole('button', { name: 'linked back' }));
      third.unmount();
      window.history.replaceState({}, '', qiaoFemale);
      renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });

      await waitFor(() => expect(screen.getByLabelText('depth')).toHaveTextContent('1'));
      expect(readModalNavigationState()).toEqual({
        depth: 1,
        session: { currentPath: qiaoFemale, pathStack: [currentLinPath(), qiaoFemale] },
      });
    });

    it('keeps the linked history when the open page is replaced, as a version change does', async () => {
      await openTwoLinkedCharacters();
      const otherVersion = '/v52/characters/%E8%8B%8F%E8%BE%B0?portrait=female';
      renderSessionProbe({ canonicalPath: suPath as import('next').Route, linkedPath: otherVersion });
      await waitFor(() => expect(screen.getByLabelText('depth')).toHaveTextContent('2'));

      fireEvent.click(screen.getByRole('button', { name: 'replace qiao' }));

      expect(readModalNavigationState()).toEqual({
        depth: 2,
        session: { currentPath: otherVersion, pathStack: [currentLinPath(), qiaoFemale, otherVersion] },
      });
    });

    it('drops the session of another page', async () => {
      await openTwoLinkedCharacters();
      window.history.replaceState({}, '', currentLinPath());
      window.sessionStorage.removeItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY);
      renderSessionProbe({ canonicalPath: currentLinPath() as import('next').Route });

      fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

      expect(readModalNavigationState().session?.pathStack).toEqual([currentLinPath(), currentQiaoPath()]);
    });
  });

  it('accepts fresh pending changelog navigation on hidden route remount', async () => {
    const firstRender = renderSessionProbe({ variant: 'changelog' });
    const changelogModalPath = '/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(pushMock).toHaveBeenCalledWith(changelogModalPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
    firstRender.unmount();
    window.history.replaceState({}, '', changelogModalPath);
    renderSessionProbe({
      canonicalPath: currentQiaoPath() as import('next').Route,
      variant: 'changelog',
    });

    await waitFor(() => {
      expect(screen.getByLabelText('depth')).toHaveTextContent('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });
  });

  it('preserves accepted pending depth when StrictMode reruns the route effect', async () => {
    const firstRender = renderSessionProbe();

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));
    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    render(
      <StrictMode>
        <ModalInteractionProvider initialState={{ variant: 'gallery', characterSequenceEntries: [] }}>
          <SessionProbe canonicalPath={currentQiaoPath() as import('next').Route} />
        </ModalInteractionProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('depth')).toHaveTextContent('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'linked back' }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
    expect(readModalNavigationSessionPath()).toBe(currentLinPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
  });

  it.each([
    { address: currentQiaoPath(), pending: currentLinPath() },
    { address: currentQiaoModalPath(), pending: currentQiaoPath() },
  ])('keeps the linked depth when a pending navigation expires at /zh$address', async ({ address, pending }) => {
    const linkedPath = `${currentQiaoPath()}?portrait=female`;
    window.history.replaceState({}, '', `/zh${address}`);
    setModalNavigationSession(1, linkedPath);
    setModalNavigationPending(pending, 60_000);

    renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });

    await waitFor(() => expect(screen.getByLabelText('depth')).toHaveTextContent('1'));
    expect(readModalNavigationPendingPath()).toBeNull();
    expect(readModalNavigationSessionPath()).toBe(linkedPath);
  });

  it('clears stale pending navigation state', async () => {
    window.history.replaceState({}, '', currentQiaoPath());
    setLegacyModalNavigationSession(1, currentQiaoPath());
    setModalNavigationPending(currentQiaoPath(), 60_000);

    renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });

    await waitFor(() => {
      expect(screen.getByLabelText('depth')).toHaveTextContent('0');
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });
  });

  it('ignores duplicate linked pushes while a pending path is active', () => {
    renderSessionProbe();

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));
    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_ROUTE_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
  });

  it('restores the Gallery modal transport entry before a linked push', () => {
    renderSessionProbe({ backgroundSearch: '?q=%E6%9E%97' });

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
      MODAL_ROUTE_NAVIGATION_OPTIONS,
    );
  });

  it('detours share-entry linked navigation through the stored close path', () => {
    window.history.replaceState({}, '', '/share/example');
    renderSessionProbe({
      closeToPath: '/v51',
      shareLanding: { name: '林若悠', version: 'v51' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(replaceMock).toHaveBeenCalledWith('/v51');
    expect(pushMock).not.toHaveBeenCalled();
    expect(consumeShareModalPendingTarget()).toBe(currentQiaoPath());
    expect(screen.getByRole('status', { name: 'share landing' })).toBeEmptyDOMElement();
  });

  it('detours share-entry replace navigation through the stored close path', () => {
    window.history.replaceState({}, '', '/share/example');
    renderSessionProbe({
      closeToPath: '/v51',
      shareLanding: { name: '林若悠', version: 'v51' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'replace qiao' }));

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/v51');
    expect(consumeShareModalPendingTarget()).toBe(currentQiaoPath());
    expect(screen.getByRole('status', { name: 'share landing' })).toBeEmptyDOMElement();
  });

  it.each([
    ['push qiao', pushMock],
    ['replace qiao', replaceMock],
    ['transition replace qiao', replaceMock],
  ] as const)('ends a share landing when %s leaves the shared character', (buttonName, navigationMock) => {
    renderSessionProbe({ shareLanding: { name: '林若悠', version: 'v51' } });
    expect(screen.getByRole('status', { name: 'share landing' })).toHaveTextContent('林若悠');

    fireEvent.click(screen.getByRole('button', { name: buttonName }));

    expect(screen.getByRole('status', { name: 'share landing' })).toBeEmptyDOMElement();
    expect(navigationMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_ROUTE_NAVIGATION_OPTIONS);
  });

  it('ends a share landing when the modal closes', () => {
    const restoreHistoryLength = mockHistoryLength(2);
    try {
      renderSessionProbe({ shareLanding: { name: '林若悠', version: 'v51' } });

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(screen.getByRole('status', { name: 'share landing' })).toBeEmptyDOMElement();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      restoreHistoryLength();
    }
  });

  it('closes linked depth by jumping back over the modal stack', async () => {
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationSession(1, currentQiaoPath());

    try {
      renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });

      await waitFor(() => {
        expect(screen.getByLabelText('depth')).toHaveTextContent('1');
      });
      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(backMock).not.toHaveBeenCalled();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('closes unlinked modal with browser back when history exists', () => {
    const restoreHistoryLength = mockHistoryLength(3);

    try {
      renderSessionProbe();

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('ignores a second close while the first close navigation is still in flight', () => {
    const restoreHistoryLength = mockHistoryLength(3);

    try {
      renderSessionProbe();

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('cancels a pending opening only once when close is triggered twice', () => {
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <OpeningHandoffProbe />
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'open pending route' }));
    expect(screen.getByRole('status', { name: 'opening handoff' })).toHaveTextContent('opening');

    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/v51', MODAL_ROUTE_NAVIGATION_OPTIONS);
  });

  it('keeps a close deferred by an in-flight linked navigation retryable', async () => {
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);

    try {
      const firstRender = renderSessionProbe();

      fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));
      expect(pushMock).toHaveBeenCalledTimes(1);

      // A close during the in-flight linked push is dropped without navigating
      // and without consuming the one-shot close guard.
      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));
      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();

      // The linked route commits; the pending navigation is accepted on remount.
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderSessionProbe({ canonicalPath: currentQiaoPath() as import('next').Route });
      await waitFor(() => {
        expect(screen.getByLabelText('depth')).toHaveTextContent('1');
      });

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('closes history-first close targets with browser back when history exists', () => {
    const restoreHistoryLength = mockHistoryLength(3);

    try {
      renderSessionProbe({
        variant: 'changelog',
        closeToPath: '/changelog',
        closeStrategy: 'history-first',
      });

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('falls back to the history-first close target when browser back is unavailable', () => {
    const restoreHistoryLength = mockHistoryLength(1);

    try {
      renderSessionProbe({
        variant: 'changelog',
        closeToPath: '/changelog',
        closeStrategy: 'history-first',
      });

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith('/changelog');
    } finally {
      restoreHistoryLength();
    }
  });

  it('closes unlinked modal to the background path when browser back is unavailable', () => {
    const restoreHistoryLength = mockHistoryLength(1);

    try {
      renderSessionProbe({ version: 'v49' });

      fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith('/v49');
    } finally {
      restoreHistoryLength();
    }
  });

  it('runs replace callbacks around transition-based replace navigation', () => {
    const onBeforeReplace = vi.fn();
    const onTransitionReplace = vi.fn();
    renderSessionProbe({ onBeforeReplace, onTransitionReplace });

    fireEvent.click(screen.getByRole('button', { name: 'transition replace qiao' }));

    expect(onBeforeReplace).toHaveBeenCalledTimes(1);
    expect(onTransitionReplace).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_ROUTE_NAVIGATION_OPTIONS);
  });

  it('uses routeAdapter targets for linked modal pushes', () => {
    const onClose = vi.fn();
    renderSessionProbe({
      routeAdapter: createEmbedRouteAdapter(onClose),
    });

    fireEvent.click(screen.getByRole('button', { name: 'push qiao' }));

    expect(pushMock).toHaveBeenCalledWith('/embed/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_ROUTE_NAVIGATION_OPTIONS);
  });

  it('delegates close to routeAdapter without navigating the iframe away', () => {
    const onClose = vi.fn();
    renderSessionProbe({
      routeAdapter: createEmbedRouteAdapter(onClose),
    });

    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('delegates routeAdapter close even while internal modal navigation is pending', () => {
    const onClose = vi.fn();
    renderSessionProbe({
      routeAdapter: createEmbedRouteAdapter(onClose),
    });
    setModalNavigationPending(currentQiaoPath());

    fireEvent.click(screen.getByRole('button', { name: 'close modal' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('restores a pending routeAdapter display path after its query-free route commits', async () => {
    const pendingDisplayPath = `/embed${currentQiaoPath()}?portrait=male`;
    window.history.replaceState({}, '', `/embed${currentQiaoPath()}`);
    setModalNavigationSession(1, pendingDisplayPath);
    setModalNavigationPending(pendingDisplayPath);

    renderSessionProbe({
      canonicalPath: currentQiaoPath() as import('next').Route,
      routeAdapter: createEmbedRouteAdapter(),
    });

    expect(window.location.pathname).toBe(`/embed${currentQiaoPath()}`);
    expect(screen.getByLabelText('href')).toHaveTextContent(`/embed${currentQiaoPath()}`);
    await waitFor(() => {
      expect(window.location.search).toBe('?portrait=male');
      expect(screen.getByLabelText('depth')).toHaveTextContent('1');
    });
  });

  it('does not restore an orphaned routeAdapter pending display path', async () => {
    const pendingDisplayPath = `/embed${currentQiaoPath()}?portrait=male`;
    window.history.replaceState({}, '', `/embed${currentQiaoPath()}`);
    setModalNavigationPending(pendingDisplayPath);

    renderSessionProbe({
      canonicalPath: currentQiaoPath() as import('next').Route,
      routeAdapter: createEmbedRouteAdapter(),
    });

    await waitForAnimationFrame();

    expect(window.location.search).toBe('');
  });

  it('does not reinterpret another surface pending path through routeAdapter', async () => {
    const pendingDisplayPath = `${currentQiaoPath()}?portrait=female`;
    window.history.replaceState({}, '', `/embed${currentQiaoPath()}`);
    setModalNavigationSession(1, pendingDisplayPath);
    setModalNavigationPending(pendingDisplayPath);

    renderSessionProbe({
      canonicalPath: currentQiaoPath() as import('next').Route,
      routeAdapter: createEmbedRouteAdapter(),
    });

    await waitForAnimationFrame();

    expect(window.location.search).toBe('');
  });
});
