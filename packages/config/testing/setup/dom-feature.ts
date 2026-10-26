// Feature suites render next/link, which needs an IntersectionObserver that
// never reports visibility so links stop flipping visibility via idle-callback
// state updates outside act. Suites whose code relies on an absent or firing
// IntersectionObserver keep their own setup instead.
if (typeof window !== 'undefined') {
  const { installNeverFiringIntersectionObserver } = await import('./intersection-observer');
  const { configure } = await import('@testing-library/react');
  const { afterAll, vi } = await import('vitest');

  installNeverFiringIntersectionObserver();

  // Lazily imported modules must finish before the jsdom environment is torn down.
  afterAll(() => vi.dynamicImportSettled());

  // The 1s testing-library default assumes an idle machine; under the parallel
  // turbo gate jsdom forks are CPU-starved and legitimate async chains (search
  // index loads, sheet transitions) exceed it. Match the suite's 30s test
  // budget with a 10s async-util budget; satisfied waits still return on the
  // first poll, so only genuinely stuck assertions pay the timeout.
  configure({ asyncUtilTimeout: 10_000 });
}

export {};
