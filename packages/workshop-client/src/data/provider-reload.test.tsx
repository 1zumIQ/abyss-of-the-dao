// @vitest-environment jsdom

import { act, render, screen } from '@testing-library/react';
import useSWR from 'swr';
import { describe, expect, it, vi } from 'vitest';

import { useWorkshopDataReload, WorkshopDataProvider } from './provider';

const key = ['workshop-data', 'test', 'resource'] as const;

function Resource({
  fetcher,
  onReload,
}: Readonly<{
  fetcher: () => Promise<string>;
  onReload: (reload: ReturnType<typeof useWorkshopDataReload>) => void;
}>) {
  const { data } = useSWR(key, fetcher);
  onReload(useWorkshopDataReload());
  return <p>{data ?? 'loading'}</p>;
}

async function mount(scopeKey: string | undefined, fetcher: () => Promise<string>) {
  let reload!: ReturnType<typeof useWorkshopDataReload>;
  render(
    <WorkshopDataProvider scopeKey={scopeKey}>
      <Resource fetcher={fetcher} onReload={(value) => { reload = value; }} />
    </WorkshopDataProvider>,
  );
  expect(await screen.findByText('first')).toBeInTheDocument();
  return () => reload;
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
    const reload = await mount(scopeKey, fetcher);

    await act(async () => {
      await expect(reload()([key])).rejects.toBe(failure);
    });

    expect(screen.getByText('first')).toBeInTheDocument();
  });

  it('resolves and shows the new data once a later reload succeeds', async () => {
    const fetcher = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce('first')
      .mockRejectedValueOnce(new Error('reload failed'))
      .mockResolvedValueOnce('second');
    const reload = await mount(scopeKey, fetcher);
    await act(async () => { await reload()([key]).catch(() => undefined); });

    await act(async () => {
      await expect(reload()([key])).resolves.toBeUndefined();
    });

    expect(screen.getByText('second')).toBeInTheDocument();
  });
});
