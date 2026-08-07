import { vi } from 'vitest';

/**
 * Shared `next/navigation` mock factory for unit tests. Test files keep a
 * single hoisted `vi.mock('next/navigation', () => createNextNavigationMock(...))`
 * call; overrides replace any of the default exports.
 */
export function createNextNavigationMock(
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    usePathname: vi.fn(() => '/'),
    useRouter: vi.fn(() => ({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
      prefetch: vi.fn(),
    })),
    useSearchParams: vi.fn(() => new URLSearchParams()),
    useParams: vi.fn(() => ({})),
    useSelectedLayoutSegments: vi.fn(() => []),
    notFound: vi.fn(),
    redirect: vi.fn(),
    ...overrides,
  };
}
