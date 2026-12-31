import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock("./DomainMigrationBanner", () => ({
  DomainMigrationBanner: () => <div>migration banner</div>,
}));

vi.mock("./FavoriteStorageNotice", () => ({
  FavoriteStorageNotice: () => <div>storage notice</div>,
}));

/** The build fixes the legacy origins, so each test loads the chrome of its own build. */
async function renderBuiltChrome(legacyOrigins: string) {
  vi.stubEnv('NEXT_PUBLIC_LEGACY_ORIGINS', legacyOrigins);
  vi.resetModules();
  const { RuntimeChrome } = await import('./RuntimeChrome');
  render(<RuntimeChrome />);
}

describe('RuntimeChrome', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('offers the migration in a build that names legacy origins', async () => {
    await renderBuiltChrome('https://legacy.example');

    expect(await screen.findByText('migration banner')).toBeInTheDocument();
    expect(screen.getByText('storage notice')).toBeInTheDocument();
  });

  it('keeps the storage notice and no migration in a build without legacy origins', async () => {
    await renderBuiltChrome('');

    expect(screen.getByText('storage notice')).toBeInTheDocument();
    await vi.dynamicImportSettled();
    expect(screen.queryByText('migration banner')).not.toBeInTheDocument();
  });
});
