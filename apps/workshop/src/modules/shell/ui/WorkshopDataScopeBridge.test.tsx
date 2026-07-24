// @vitest-environment jsdom

import {
  act,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { WorkshopDataScopeBridge } from './WorkshopDataScopeBridge';

const state = vi.hoisted(() => ({ revision: 0 }));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    snapshot: { sessionRevision: state.revision },
  }),
}));

const caches: Map<unknown, unknown>[] = [];

beforeEach(() => {
  caches.length = 0;
});

function CacheProbe() {
  const { cache } = useSWRConfig();
  caches.push(cache as Map<unknown, unknown>);
  return <span>ready</span>;
}

function PrivateDataProbe({
  onMutate,
  read,
}: Readonly<{
  onMutate: (mutate: () => Promise<string | undefined>) => void;
  read: () => Promise<string>;
}>) {
  const { data, mutate } = useSWR(['private-data'], read);
  const { cache } = useSWRConfig();
  caches.push(cache as Map<unknown, unknown>);
  useEffect(() => {
    onMutate(mutate);
  }, [mutate, onMutate]);
  return <span data-testid="private-data">{data ?? 'loading'}</span>;
}

describe('WorkshopDataScopeBridge', () => {
  it('replaces the entire cache when the authoritative session changes', () => {
    state.revision = 1;
    const view = render(
      <WorkshopDataScopeBridge><CacheProbe /></WorkshopDataScopeBridge>,
    );
    const first = caches.at(-1);
    first?.set('private', 'account-a');

    state.revision = 2;
    view.rerender(
      <WorkshopDataScopeBridge><CacheProbe /></WorkshopDataScopeBridge>,
    );
    const second = caches.at(-1);

    expect(screen.getByText('ready')).toBeInTheDocument();
    expect(second).not.toBe(first);
    expect(second?.has('private')).toBe(false);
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
    const view = render(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readFirst} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(readFirst).toHaveBeenCalledOnce());
    const firstCache = caches.at(-1);

    state.revision = 11;
    view.rerender(
      <WorkshopDataScopeBridge>
        <PrivateDataProbe onMutate={onMutate} read={readSecond} />
      </WorkshopDataScopeBridge>,
    );
    await waitFor(() => expect(readSecond).toHaveBeenCalledOnce());
    const currentCache = caches.at(-1);
    expect(currentCache).not.toBe(firstCache);

    await act(async () => {
      resolveFirst('account-a');
      await first;
    });
    expect(screen.getByTestId('private-data')).toHaveTextContent('loading');
    expect(JSON.stringify([...currentCache!.values()])).not.toContain('account-a');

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
});
