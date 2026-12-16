// @vitest-environment jsdom

import { act, render, screen } from '@testing-library/react';
import useSWR from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useWorkshopDataReload, WorkshopDataProvider } from './provider';

const key = ['workshop-data', 'test', 'resource'] as const;

function Resource({ fetcher }: Readonly<{ fetcher: () => Promise<string> }>) {
  const { data } = useSWR(key, fetcher);
  return <p>{data ?? 'loading'}</p>;
}

function Reloader({
  onReload,
}: Readonly<{ onReload: (reload: ReturnType<typeof useWorkshopDataReload>) => void }>) {
  onReload(useWorkshopDataReload());
  return null;
}

async function mount(scopeKey: string | undefined, fetcher: () => Promise<string>) {
  let reload!: ReturnType<typeof useWorkshopDataReload>;
  const element = (showResource: boolean) => (
    <WorkshopDataProvider scopeKey={scopeKey}>
      {showResource ? <Resource fetcher={fetcher} /> : null}
      <Reloader onReload={(value) => { reload = value; }} />
    </WorkshopDataProvider>
  );
  const view = render(element(true));
  expect(await screen.findByText('first')).toBeInTheDocument();
  return {
    reload: () => reload,
    hideResource: () => view.rerender(element(false)),
  };
}

describe.each([
  ['a scoped', 'session-a'],
  ['an unscoped', undefined],
])('Workshop data reload of %s resource', (_name, scopeKey) => {
  it('rejects when the reload fails, keeping the last data', async () => {
    const failure = new Error('reload failed');
    const fetcher = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(failure);
    const view = await mount(scopeKey, fetcher);

    await act(async () => {
      await expect(view.reload()([key])).rejects.toBe(failure);
    });

    expect(screen.getByText('first')).toBeInTheDocument();
  });

  it('resolves and shows the new data once a later reload succeeds', async () => {
    const fetcher = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('reload failed'))
      .mockResolvedValueOnce('second');
    const view = await mount(scopeKey, fetcher);
    await act(async () => { await view.reload()([key]).catch(() => undefined); });

    await act(async () => {
      await expect(view.reload()([key])).resolves.toBeUndefined();
    });

    expect(screen.getByText('second')).toBeInTheDocument();
  });

  it('ignores an earlier failure of a resource no view shows any more', async () => {
    const fetcher = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('reload failed'));
    const view = await mount(scopeKey, fetcher);
    await act(async () => { await view.reload()([key]).catch(() => undefined); });
    view.hideResource();

    await act(async () => {
      await expect(view.reload()([key])).resolves.toBeUndefined();
    });
  });
});

describe('An explicit Workshop data reload', () => {
  afterEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  // Hidden pages skip periodic refresh and scheduled retries, never a read a command asked for.
  it('reads while the page is hidden', async () => {
    const fetcher = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');
    const view = await mount('session-a', fetcher);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

    await act(async () => {
      await view.reload()([key]);
    });

    expect(screen.getByText('second')).toBeInTheDocument();
  });
});
