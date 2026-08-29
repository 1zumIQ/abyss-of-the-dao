import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ImageSettingsSection } from './ImageSettingsSection';

describe('ImageSettingsSection', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows independent nai and real image switches off by default and toggles them', async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <ImageSettingsSection />
      </UserPreferencesProvider>,
    );

    const naiToggle = screen.getByRole('switch', { name: 'NAI 图片' });
    const realToggle = screen.getByRole('switch', { name: '真人图片' });
    expect(naiToggle).toHaveAttribute('aria-checked', 'false');
    expect(realToggle).toHaveAttribute('aria-checked', 'false');

    await user.click(naiToggle);
    await user.click(realToggle);
    expect(screen.getByRole('switch', { name: 'NAI 图片' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: '真人图片' })).toHaveAttribute('aria-checked', 'true');
  });
});
