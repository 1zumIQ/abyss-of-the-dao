/** @vitest-environment jsdom */

import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const refresh = vi.fn();
  return {
    refresh,
    router: Object.freeze({ refresh }),
    useWorkshopBrowserAuth: vi.fn(),
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
}));

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: mocks.useWorkshopBrowserAuth,
}));

import { AccessGateRefreshBridge } from './AccessGateRefreshBridge';

/** Renders the bridge over a browser session that starts at `initialSessionKey` and can change. */
function renderBridge(initialSessionKey?: string) {
  let listener: (() => void) | undefined;
  let snapshot = {
    session: initialSessionKey ? { sessionKey: initialSessionKey } : undefined,
    sessionRevision: 0,
    flow: { generation: 0, phase: 'idle' } as { generation: number; phase: string; continuation?: string },
  };
  const unsubscribe = vi.fn();
  const facade = {
    getSnapshot: () => snapshot,
    subscribe: (notify: () => void) => {
      listener = notify;
      return unsubscribe;
    },
  };
  mocks.useWorkshopBrowserAuth.mockReturnValue({ facade });
  const rendered = render(<AccessGateRefreshBridge />);
  return {
    ...rendered,
    emitSession(sessionKey?: string) {
      snapshot = {
        ...snapshot,
        session: sessionKey ? { sessionKey } : undefined,
        sessionRevision: snapshot.sessionRevision + 1,
      };
      act(() => listener?.());
    },
    emitFlow(phase: string, continuation?: string) {
      snapshot = { ...snapshot, flow: { generation: 1, phase, continuation } };
      act(() => listener?.());
    },
    unsubscribe,
  };
}

beforeEach(() => {
  mocks.refresh.mockReset();
  mocks.useWorkshopBrowserAuth.mockReset();
});

describe('Workshop access gate auth refresh bridge', () => {
  it.each([
    ['a sign-in', undefined, 'first-session-key'],
    ['an account switch', 'first-session-key', 'second-session-key'],
    ['a sign-out', 'first-session-key', undefined],
  ] as const)('refreshes once after %s, however often it is reported', (_, initial, next) => {
    const bridge = renderBridge(initial);

    bridge.emitSession(next);
    bridge.emitSession(next);

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it('does not refresh merely because an authenticated bridge mounted', () => {
    const bridge = renderBridge('existing-session-key');

    bridge.emitSession('existing-session-key');

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('waits for the embedded Cookie to be confirmed before refreshing', () => {
    const bridge = renderBridge();
    bridge.emitFlow('verifying-session');
    bridge.emitSession('adopted');
    bridge.emitSession('adopted');
    expect(mocks.refresh).not.toHaveBeenCalled();

    bridge.emitFlow('authenticated');
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it('opens for a committed session while its confirmation waits for a click', () => {
    const bridge = renderBridge();
    bridge.emitFlow('verifying-session');
    bridge.emitSession('adopted');
    bridge.emitFlow('verifying-session', 'confirm-session');
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it('leaves a consumer-only authorization on the page', () => {
    const bridge = renderBridge();
    bridge.emitFlow('establishing-session');
    bridge.emitFlow('authenticated');
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('stops listening for session changes once unmounted', () => {
    const bridge = renderBridge('existing-session-key');

    bridge.unmount();

    expect(bridge.unsubscribe).toHaveBeenCalledOnce();
  });
});
