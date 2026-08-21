import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ImageSettingsSection } from './ImageSettingsSection';

describe('ImageSettingsSection', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows the nai images switch off by default and toggles it on click', async () => {
    const user = userEvent.setup();

    render(
      <UserPreferencesProvider initialVersion="v51">
        <ImageSettingsSection />
      </UserPreferencesProvider>,
    );

    const toggle = screen.getByRole('switch', { name: 'NAI 图片' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await user.click(toggle);
    expect(screen.getByRole('switch', { name: 'NAI 图片' })).toHaveAttribute('aria-checked', 'true');
  });
});
