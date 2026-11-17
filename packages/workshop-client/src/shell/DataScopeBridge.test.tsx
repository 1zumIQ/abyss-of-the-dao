// @vitest-environment jsdom

import type { BrowserAuthFacade, BrowserAuthSnapshot } from '@daoyuan/auth/browser';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import useSWR, { useSWRConfig, type ScopedMutator } from 'swr';
import useSWRInfinite from 'swr/infinite';
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { DataScopeBridge } from './DataScopeBridge';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

/**
 * An auth facade that only publishes snapshots: the bridge observes the
 * session it reports and nothing else.
 */
function createSessionFacade() {
  const listeners = new Set<() => void>();
  let snapshot: BrowserAuthSnapshot = {
    status: 'unauthenticated',
    sessionRevision: 0,
    consumerAuthorizations: [],
    flow: { generation: 0, phase: 'idle' },
  };
  const facade = {
    start: () => undefined,
    stop: () => undefined,
    setSurface: () => undefined,
    loadSession: async () => ({ kind: 'unauthenticated', reason: 'missing' }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    subscribeLoginResults: () => () => undefined,
    subscribeSessionChanges: () => () => undefined,
    getSnapshot: () => snapshot,
  } as unknown as BrowserAuthFacade;
  return {
    facade,
    /** Reports a session refresh (`revision`) for the account `sessionKey`. */
    publish(revision: number, sessionKey: string) {
      snapshot = {
        ...snapshot,
        status: 'authenticated',
        sessionRevision: revision,
        session: { sessionKey } as NonNullable<BrowserAuthSnapshot['session']>,
      };
      act(() => { for (const listener of listeners) listener(); });
    },
  };
}

function renderBridge(children: ReactNode, revision: number, sessionKey: string) {
  const auth = createSessionFacade();
  const tree = (next: ReactNode) => (
    <WorkshopBrowserAuthProvider createFacade={() => auth.facade}>
      <DataScopeBridge>{next}</DataScopeBridge>
    </WorkshopBrowserAuthProvider>
  );
  auth.publish(revision, sessionKey);
  const view = render(tree(children));
  return {
    publish: auth.publish,
    rerender: (next: ReactNode) => view.rerender(tree(next)),
  };
}

function PrivateDataProbe({
  read,
}: Readonly<{
  read: () => Promise<string>;
}>) {
  const { data } = useSWR(['private-data'], read);
  return <output aria-label="Private data">{data ?? 'loading'}</output>;
}

function WorkspaceInteractionProbe({
  onMount,
  onUnmount,
}: Readonly<{
  onMount: () => void;
  onUnmount: () => void;
}>) {
  const [value, setValue] = useState('');
  useEffect(() => {
    onMount();
    return onUnmount;
  }, [onMount, onUnmount]);
  return (
    <label>
      Private workspace input
      <input
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
      />
    </label>
  );
}

function InfiniteDataProbe({
  read,
}: Readonly<{
  read: (key: readonly [string, number]) => Promise<string>;
}>) {
  const { data } = useSWRInfinite<string>(
    (index) => (
      index === 0
        ? ['private-infinite-data', index] as const
        : null
    ),
    read,
  );
  return <output aria-label="Infinite data">{data?.[0] ?? 'loading'}</output>;
}

function GlobalMutateProbe({
  onMutate,
}: Readonly<{
  onMutate: (mutate: ScopedMutator) => void;
}>) {
  const { mutate } = useSWRConfig();
  useEffect(() => {
    onMutate(mutate);
  }, [mutate, onMutate]);
  return null;
}

function privateData(): HTMLElement {
  return screen.getByRole('status', { name: 'Private data' });
}

describe('DataScopeBridge', () => {
  describe('cache scope', () => {
    it('keeps cached data across a same-account session refresh', async () => {
      const read = vi.fn(async () => 'account-a');
      const bridge = renderBridge(<PrivateDataProbe read={read} />, 1, 'account-a-session-key');
      await waitFor(() => expect(privateData()).toHaveTextContent('account-a'));

      bridge.publish(2, 'account-a-session-key');

      expect(privateData()).toHaveTextContent('account-a');
      expect(read).toHaveBeenCalledOnce();
    });

    it('reads again under a new account', async () => {
      const readFirst = vi.fn(async () => 'account-a');
      const readSecond = vi.fn(async () => 'account-b');
      const bridge = renderBridge(<PrivateDataProbe read={readFirst} />, 1, 'account-a-session-key');
      await waitFor(() => expect(privateData()).toHaveTextContent('account-a'));

      bridge.rerender(<PrivateDataProbe read={readSecond} />);
      bridge.publish(3, 'account-b-session-key');

      await waitFor(() => expect(privateData()).toHaveTextContent('account-b'));
      expect(readSecond).toHaveBeenCalledOnce();
      expect(readFirst).toHaveBeenCalledOnce();
    });
  });

  it('keeps a late response from the previous account out of the new scope', async () => {
    let resolveFirst: (value: string) => void = () => undefined;
    let resolveSecond: (value: string) => void = () => undefined;
    const first = new Promise<string>((resolve) => { resolveFirst = resolve; });
    const second = new Promise<string>((resolve) => { resolveSecond = resolve; });
    const readFirst = vi.fn(() => first);
    const readSecond = vi.fn(() => second);
    const bridge = renderBridge(<PrivateDataProbe read={readFirst} />, 10, 'account-a-session-key');
    await waitFor(() => expect(readFirst).toHaveBeenCalledOnce());

    bridge.rerender(<PrivateDataProbe read={readSecond} />);
    bridge.publish(11, 'account-b-session-key');
    await waitFor(() => expect(readSecond).toHaveBeenCalledOnce());
    await act(async () => {
      resolveFirst('account-a');
      await first;
    });
    expect(privateData()).toHaveTextContent('loading');

    await act(async () => {
      resolveSecond('account-b');
      await second;
    });
    expect(privateData()).toHaveTextContent('account-b');
  });

  it.each([
    { change: 'a same-account refresh', sessionKey: 'account-a-session-key' },
    { change: 'an account-scope rotation', sessionKey: 'account-b-session-key' },
  ])('keeps private state, focus and the mounted subtree across $change', ({ sessionKey }) => {
    const onMount = vi.fn();
    const onUnmount = vi.fn();
    const bridge = renderBridge(
      <WorkspaceInteractionProbe onMount={onMount} onUnmount={onUnmount} />,
      30,
      'account-a-session-key',
    );
    const input = screen.getByRole('textbox', { name: 'Private workspace input' });
    fireEvent.change(input, { target: { value: '尚未提交的内容' } });
    input.focus();

    bridge.publish(31, sessionKey);

    expect(input).toHaveValue('尚未提交的内容');
    expect(input).toHaveFocus();
    expect(onMount).toHaveBeenCalledOnce();
    expect(onUnmount).not.toHaveBeenCalled();
  });

  describe('infinite data', () => {
    it('passes its own key to the fetcher', async () => {
      const read = vi.fn(async () => 'account-a-page');
      renderBridge(<InfiniteDataProbe read={read} />, 40, 'account-a-session-key');

      await waitFor(() => expect(screen.getByRole('status', { name: 'Infinite data' }))
        .toHaveTextContent('account-a-page'));
      expect(read).toHaveBeenCalledWith(['private-infinite-data', 0]);
    });

    it('keeps its cache on refresh and reads again under a new account', async () => {
      const readFirst = vi.fn(async () => 'account-a-page');
      const readSecond = vi.fn(async () => 'account-b-page');
      const bridge = renderBridge(<InfiniteDataProbe read={readFirst} />, 40, 'account-a-session-key');
      await waitFor(() => expect(readFirst).toHaveBeenCalledOnce());

      bridge.publish(41, 'account-a-session-key');
      expect(readFirst).toHaveBeenCalledOnce();
      bridge.rerender(<InfiniteDataProbe read={readSecond} />);
      bridge.publish(42, 'account-b-session-key');

      await waitFor(() => expect(screen.getByRole('status', { name: 'Infinite data' }))
        .toHaveTextContent('account-b-page'));
      expect(readSecond).toHaveBeenCalledWith(['private-infinite-data', 0]);
    });
  });

  it('applies a global mutation through the public key', async () => {
    const read = vi.fn(async () => 'server-value');
    let globalMutate: ScopedMutator | undefined;
    renderBridge(
      <>
        <GlobalMutateProbe onMutate={(mutate) => { globalMutate = mutate; }} />
        <PrivateDataProbe read={read} />
      </>,
      50,
      'account-a-session-key',
    );
    await waitFor(() => expect(privateData()).toHaveTextContent('server-value'));

    await act(async () => {
      await globalMutate?.(['private-data'], 'optimistic-value', { revalidate: false });
    });

    expect(privateData()).toHaveTextContent('optimistic-value');
    expect(read).toHaveBeenCalledOnce();
  });
});
