import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import { useLocalStorageState } from "./useLocalStorage";

const stringCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.string(),
  persistedSchema: z.union([
    z.string().transform((data) => ({ schemaVersion: 0 as const, data })),
    createEnvelopeSchema(1, z.string()),
  ]),
  migrate: (persisted) => persisted.data,
});

/** What a browser does in this tab when another tab stores a value. */
function storeFromAnotherTab(key: string, newValue: string | null) {
  const oldValue = window.localStorage.getItem(key);
  if (newValue === null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: window.localStorage }));
}

function LocalStorageProbe({ renderValues }: { renderValues: string[] }) {
  const [value] = useLocalStorageState('hydration-test-key', 'initial', stringCodec);
  renderValues.push(value);

  return <div data-testid="stored-value">{value}</div>;
}

describe('useLocalStorageState', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('keeps the initial render deterministic before hydrating stored state', async () => {
    window.localStorage.setItem('hydration-test-key', JSON.stringify('stored'));
    const renderValues: string[] = [];

    render(<LocalStorageProbe renderValues={renderValues} />);

    expect(renderValues[0]).toBe('initial');
    await waitFor(() => {
      expect(screen.getByTestId('stored-value')).toHaveTextContent('stored');
    });
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('hydration-test-key') ?? 'null')).toEqual({
        schemaVersion: 1,
        data: 'stored',
      });
    });
  });

  it('adopts a value another tab stored after hydration', async () => {
    const theirs = JSON.stringify({ schemaVersion: 1, data: 'theirs' });
    const { result } = renderHook(() => useLocalStorageState('hydration-test-key', 'initial', stringCodec));
    await waitFor(() => expect(result.current[2]).toBe(true));

    act(() => storeFromAnotherTab('hydration-test-key', theirs));

    await waitFor(() => expect(result.current[0]).toBe('theirs'));
    expect(window.localStorage.getItem('hydration-test-key')).toBe(theirs);
  });

  it('keeps its value when another tab removes the key', async () => {
    window.localStorage.setItem('hydration-test-key', JSON.stringify({ schemaVersion: 1, data: 'mine' }));
    const { result } = renderHook(() => useLocalStorageState('hydration-test-key', 'initial', stringCodec));
    await waitFor(() => expect(result.current[0]).toBe('mine'));

    act(() => storeFromAnotherTab('hydration-test-key', null));

    expect(result.current[0]).toBe('mine');
  });
});
