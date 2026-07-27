// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect, useState } from 'react';
import useSWR, { useSWRConfig, type ScopedMutator } from 'swr';
import useSWRInfinite from 'swr/infinite';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { WorkshopDataScopeBridge } from './WorkshopDataScopeBridge';

const state = vi.hoisted(() => ({
  revision: 0,
  sessionKey: undefined as string | undefined,
}));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    snapshot: {
      sessionRevision: state.revision,
      ...(state.sessionKey
        ? { session: { sessionKey: state.sessionKey } }
        : {}),
    },
  }),
}));

beforeEach(() => {
  state.revision = 0;
  state.sessionKey = undefined;
});

function PrivateDataProbe({
  onMutate,
  read,
}: Readonly<{
  onMutate: (mutate: () => Promise<string | undefined>) => void;
  read: () => Promise<string>;
}>) {
  const { data, mutate } = useSWR(['private-data'], read);
  useEffect(() => {
    onMutate(mutate);
  }, [mutate, onMutate]);
  return <span data-testid="private-data">{data ?? 'loading'}</span>;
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
      私有工作区输入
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
  return <span data-testid="infinite-data">{data?.[0] ?? 'loading'}</span>;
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

describe('WorkshopDataScopeBridge', () => {
  it('keeps the scope for a same-account refresh and rotates it for new authority', async () => {
    const readFirst = vi.fn(async () => 'account-a');
    const readSecond = vi.fn(async () => 'account-b');
    const onMutate = vi.fn();

    state.revision = 1;
    state.sessionKey = 'account-a-session-key';
    const view = render(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    expect(await screen.findByText('account-a')).toBeInTheDocument();
    expect(readFirst).toHaveBeenCalledOnce();

    state.revision = 2;
    view.rerender(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    expect(screen.getByTestId('private-data')).toHaveTextContent('account-a');
    expect(readFirst).toHaveBeenCalledOnce();

    state.revision = 3;
    state.sessionKey = 'account-b-session-key';
    view.rerender(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readSecond} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(readSecond).toHaveBeenCalledOnce());
    expect(await screen.findByText('account-b')).toBeInTheDocument();
    expect(readFirst).toHaveBeenCalledOnce();
  });

  it('keeps a late response from the previous account out of the new scope', async () => {
    let resolveFirst: (value: string) => void = () => undefined;
    let resolveSecond: (value: string) => void = () => undefined;
    const first = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<string>((resolve) => {
      resolveSecond = resolve;
    });
    const readFirst = vi.fn(() => first);
    const readSecond = vi.fn(() => second);
    const onMutate = vi.fn();

    state.revision = 10;
    state.sessionKey = 'account-a-session-key';
    const view = render(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(readFirst).toHaveBeenCalledOnce());

    state.revision = 11;
    state.sessionKey = 'account-b-session-key';
    view.rerender(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readSecond} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(readSecond).toHaveBeenCalledOnce());

    await act(async () => {
      resolveFirst('account-a');
      await first;
    });
    expect(screen.getByTestId('private-data')).toHaveTextContent('loading');

    await act(async () => {
      resolveSecond('account-b');
      await second;
    });
    expect(screen.getByTestId('private-data')).toHaveTextContent('account-b');
    expect(screen.queryByText('account-a')).not.toBeInTheDocument();
  });

  it('does not let a superseded same-key response overwrite newer data', async () => {
    let resolveOld: (value: string) => void = () => undefined;
    let resolveCurrent: (value: string) => void = () => undefined;
    const oldRequest = new Promise<string>((resolve) => {
      resolveOld = resolve;
    });
    const currentRequest = new Promise<string>((resolve) => {
      resolveCurrent = resolve;
    });
    const read = vi.fn()
      .mockReturnValueOnce(oldRequest)
      .mockReturnValueOnce(currentRequest);
    const onMutate = vi.fn<
      (mutate: () => Promise<string | undefined>) => void
    >();

    state.revision = 20;
    state.sessionKey = 'account-a-session-key';
    render(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={read} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    const revalidatePrivateData = onMutate.mock.lastCall?.[0];
    act(() => {
      void revalidatePrivateData?.();
    });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveCurrent('current');
      await currentRequest;
    });
    expect(screen.getByTestId('private-data')).toHaveTextContent('current');

    await act(async () => {
      resolveOld('stale');
      await oldRequest;
    });
    expect(screen.getByTestId('private-data')).toHaveTextContent('current');
  });

  it('preserves private state and focus across refresh and account-scope rotation', () => {
    const onMount = vi.fn();
    const onUnmount = vi.fn();
    state.revision = 30;
    state.sessionKey = 'account-a-session-key';
    const view = render(
      <WorkshopDataScopeBridge>
        <WorkspaceInteractionProbe
          onMount={onMount}
          onUnmount={onUnmount}
        />
      </WorkshopDataScopeBridge>,
    );
    const input = screen.getByRole('textbox', { name: '私有工作区输入' });
    fireEvent.change(input, { target: { value: '尚未提交的内容' } });
    input.focus();

    state.revision = 31;
    view.rerender(
      <WorkshopDataScopeBridge>
        <WorkspaceInteractionProbe
          onMount={onMount}
          onUnmount={onUnmount}
        />
      </WorkshopDataScopeBridge>,
    );
    expect(input).toHaveValue('尚未提交的内容');
    expect(input).toHaveFocus();
    expect(onMount).toHaveBeenCalledOnce();
    expect(onUnmount).not.toHaveBeenCalled();

    state.revision = 32;
    state.sessionKey = 'account-b-session-key';
    view.rerender(
      <WorkshopDataScopeBridge>
        <WorkspaceInteractionProbe
          onMount={onMount}
          onUnmount={onUnmount}
        />
      </WorkshopDataScopeBridge>,
    );
    expect(input).toHaveValue('尚未提交的内容');
    expect(input).toHaveFocus();
    expect(onMount).toHaveBeenCalledOnce();
    expect(onUnmount).not.toHaveBeenCalled();
  });

  it('scopes infinite data without changing its fetcher contract', async () => {
    const readFirst = vi.fn(async () => 'account-a-page');
    const readSecond = vi.fn(async () => 'account-b-page');
    state.revision = 40;
    state.sessionKey = 'account-a-session-key';
    const view = render(
      <WorkshopDataScopeBridge>
        <InfiniteDataProbe read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    expect(await screen.findByText('account-a-page')).toBeInTheDocument();
    expect(readFirst).toHaveBeenCalledWith(['private-infinite-data', 0]);

    state.revision = 41;
    view.rerender(
      <WorkshopDataScopeBridge>
        <InfiniteDataProbe read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    expect(readFirst).toHaveBeenCalledOnce();

    state.revision = 42;
    state.sessionKey = 'account-b-session-key';
    view.rerender(
      <WorkshopDataScopeBridge>
        <InfiniteDataProbe read={readSecond} />
      </WorkshopDataScopeBridge>,
    );
    expect(await screen.findByText('account-b-page')).toBeInTheDocument();
    expect(readSecond).toHaveBeenCalledWith(['private-infinite-data', 0]);
  });

  it('scopes global mutations while preserving their public key contract', async () => {
    const read = vi.fn(async () => 'server-value');
    const onBoundMutate = vi.fn();
    const onGlobalMutate = vi.fn();
    state.revision = 50;
    state.sessionKey = 'account-a-session-key';
    render(
      <WorkshopDataScopeBridge>
        <GlobalMutateProbe onMutate={onGlobalMutate} />
        <PrivateDataProbe onMutate={onBoundMutate} read={read} />
      </WorkshopDataScopeBridge>,
    );
    expect(await screen.findByText('server-value')).toBeInTheDocument();
    const globalMutate = onGlobalMutate.mock.lastCall?.[0] as
      | ScopedMutator
      | undefined;
    expect(globalMutate).toBeDefined();

    await act(async () => {
      await globalMutate?.(
        ['private-data'],
        'optimistic-value',
        { revalidate: false },
      );
    });

    expect(screen.getByTestId('private-data'))
      .toHaveTextContent('optimistic-value');
    expect(read).toHaveBeenCalledOnce();
  });
});
