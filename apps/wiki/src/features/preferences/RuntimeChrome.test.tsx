import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';
import { render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { RuntimeChrome } from "./RuntimeChrome";

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: vi.fn(),
}); });

vi.mock("./DomainMigrationBanner", () => ({
  DomainMigrationBanner: () => <div>migration banner</div>,
}));

vi.mock("./FavoriteStorageNotice", () => ({
  FavoriteStorageNotice: () => null,
}));

const mockUsePathname = usePathname as MockedFunction<typeof usePathname>;

describe('RuntimeChrome', () => {
  beforeEach(() => {
    mockUsePathname.mockReset();
  });

  it('hides runtime chrome on embed routes', () => {
    mockUsePathname.mockReturnValue('/embed/v52/characters/%E6%9E%97%E9%9B%AA');

    render(<RuntimeChrome />);

    expect(screen.queryByText('migration banner')).not.toBeInTheDocument();
  });

  it('renders runtime chrome on normal routes', () => {
    mockUsePathname.mockReturnValue('/v52');

    render(<RuntimeChrome />);

    expect(screen.getByText('migration banner')).toBeInTheDocument();
  });

  it('does not treat similarly prefixed non-embed routes as embeds', () => {
    mockUsePathname.mockReturnValue('/embedded/v52');

    render(<RuntimeChrome />);

    expect(screen.getByText('migration banner')).toBeInTheDocument();
  });
});
