import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ImageSettingsSection } from "./ImageSettingsSection";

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

    const naiToggle = screen.getByRole('switch', { name: "NAI images" });
    const realToggle = screen.getByRole('switch', { name: "Photographic images" });
    expect(naiToggle).toHaveAttribute('aria-checked', 'false');
    expect(realToggle).toHaveAttribute('aria-checked', 'false');

    await user.click(naiToggle);
    await user.click(realToggle);
    expect(screen.getByRole('switch', { name: "NAI images" })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: "Photographic images" })).toHaveAttribute('aria-checked', 'true');
  });
});
