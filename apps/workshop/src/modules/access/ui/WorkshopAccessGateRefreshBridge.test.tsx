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

vi.mock('@/modules/shell/ui/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: mocks.useWorkshopBrowserAuth,
}));

import { WorkshopAccessGateRefreshBridge } from './WorkshopAccessGateRefreshBridge';

function renderBridge(initialSessionKey?: string) {
  let listener: ((session: { sessionKey: string } | undefined) => void)
    | undefined;
  const unsubscribe = vi.fn();
  const facade = {
    getSnapshot: () => ({
      session: initialSessionKey
        ? { sessionKey: initialSessionKey }
        : undefined,
    }),
    subscribeSessionChanges: vi.fn((
      nextListener: typeof listener,
    ) => {
      listener = nextListener;
      return unsubscribe;
    }),
  };
  mocks.useWorkshopBrowserAuth.mockReturnValue({ facade });
  const rendered = render(<WorkshopAccessGateRefreshBridge />);
  return {
    ...rendered,
    emitSession(sessionKey?: string) {
      act(() => listener?.(
        sessionKey ? { sessionKey } : undefined,
      ));
    },
    facade,
    unsubscribe,
  };
}

beforeEach(() => {
  mocks.refresh.mockReset();
  mocks.useWorkshopBrowserAuth.mockReset();
});

describe('Workshop access gate auth refresh bridge', () => {
  it('refreshes after login, account switch, and logout terminal changes', () => {
    const bridge = renderBridge();

    bridge.emitSession('first-session-key');
    bridge.emitSession('first-session-key');
    bridge.emitSession('second-session-key');
    bridge.emitSession();
    bridge.emitSession();

    expect(mocks.refresh).toHaveBeenCalledTimes(3);
    expect(bridge.facade.subscribeSessionChanges).toHaveBeenCalledOnce();
  });

  it('does not refresh merely because an authenticated bridge mounted', () => {
    const bridge = renderBridge('existing-session-key');

    expect(mocks.refresh).not.toHaveBeenCalled();
    bridge.emitSession('existing-session-key');
    expect(mocks.refresh).not.toHaveBeenCalled();

    bridge.unmount();
    expect(bridge.unsubscribe).toHaveBeenCalledOnce();
  });
});
