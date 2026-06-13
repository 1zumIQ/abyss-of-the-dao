import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  UserPreferencesProvider,
  useUserPreferences,
} from './UserPreferencesProvider';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '../domain/preferences';

function Probe() {
  const { favoriteNames, defaultVersion, toggleFavorite, setDefaultVersion } = useUserPreferences();
  return (
    <div>
      <p data-testid="favorites">{[...favoriteNames].join(',')}</p>
      <p data-testid="version">{defaultVersion}</p>
      <button type="button" onClick={() => toggleFavorite('林若悠')}>toggle favorite</button>
      <button type="button" onClick={() => setDefaultVersion('v49')}>set version</button>
    </div>
  );
}

describe('UserPreferencesProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('hydrates favorites and version from localStorage and writes updates back', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['林若悠', 1, '乔梦玉']));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v50'));
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('favorites')).toHaveTextContent('林若悠,乔梦玉'));
    expect(screen.getByTestId('version')).toHaveTextContent('v50');

    await user.click(screen.getByRole('button', { name: 'toggle favorite' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? '[]')).toEqual(['乔梦玉']);
    });

    await user.click(screen.getByRole('button', { name: 'set version' }));
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(VERSION_STORAGE_KEY) ?? 'null')).toBe('v49');
    });
  });

  it('normalizes corrupt version storage to the initial concrete version', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('latest'));

    render(
      <UserPreferencesProvider initialVersion="v50">
        <Probe />
      </UserPreferencesProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('version')).toHaveTextContent('v50'));
  });
});
