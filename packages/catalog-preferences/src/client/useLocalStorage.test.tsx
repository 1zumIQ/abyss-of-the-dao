import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { useLocalStorageState } from './useLocalStorage';

const stringCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.string(),
  persistedSchema: z.union([
    z.string().transform((data) => ({ schemaVersion: 0 as const, data })),
    createEnvelopeSchema(1, z.string()),
  ]),
  migrate: (persisted) => persisted.data,
});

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
});
