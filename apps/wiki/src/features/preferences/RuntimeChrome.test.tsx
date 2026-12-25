import { afterEach, beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';
import { render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: vi.fn(),
}); });

vi.mock("./DomainMigrationBanner", () => ({
  DomainMigrationBanner: () => <div>migration banner</div>,
}));

vi.mock("./FavoriteStorageNotice", () => ({
  FavoriteStorageNotice: () => <div>storage notice</div>,
}));

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;

/** The build fixes the legacy origins, so each test loads the chrome of its own build. */
async function renderBuiltChrome(legacyOrigins: string) {
  vi.stubEnv('NEXT_PUBLIC_LEGACY_ORIGINS', legacyOrigins);
  vi.resetModules();
  const { RuntimeChrome } = await import('./RuntimeChrome');
  render(<RuntimeChrome />);
}

describe('RuntimeChrome', () => {
  beforeEach(() => {
    mockUsePathname.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('hides runtime chrome on embed routes', async () => {
    mockUsePathname.mockReturnValue('/embed/v52/characters/%E6%9E%97%E9%9B%AA');

    await renderBuiltChrome('https://legacy.example');

    expect(screen.queryByText('storage notice')).not.toBeInTheDocument();
    expect(screen.queryByText('migration banner')).not.toBeInTheDocument();
  });

  it.each(['/v52', '/embedded/v52'])('offers the migration at %s in a build that names legacy origins', async (pathname) => {
    mockUsePathname.mockReturnValue(pathname);

    await renderBuiltChrome('https://legacy.example');

    expect(await screen.findByText('migration banner')).toBeInTheDocument();
    expect(screen.getByText('storage notice')).toBeInTheDocument();
  });

  it('keeps the storage notice and no migration in a build without legacy origins', async () => {
    mockUsePathname.mockReturnValue('/v52');

    await renderBuiltChrome('');

    expect(screen.getByText('storage notice')).toBeInTheDocument();
    await vi.dynamicImportSettled();
    expect(screen.queryByText('migration banner')).not.toBeInTheDocument();
  });
});
