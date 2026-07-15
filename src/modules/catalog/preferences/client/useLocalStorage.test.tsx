import { render, screen, waitFor } from '@testing-library/react';
import { useLocalStorageState } from './useLocalStorage';

function LocalStorageProbe({ renderValues }: { renderValues: string[] }) {
  const [value] = useLocalStorageState('hydration-test-key', 'initial');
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
  });
});
