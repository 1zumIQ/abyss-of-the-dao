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

/** Expose a browser's session entries in jsdom and observe traversal without leaving the test document. */
export function stubNavigationHistory(paths: readonly string[], current = paths.length - 1) {
  const entries = paths.map((path, index) => ({ index, url: new URL(path, window.location.origin).href }));
  vi.stubGlobal('navigation', { currentEntry: entries[current], entries: () => entries });
  return vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
}
