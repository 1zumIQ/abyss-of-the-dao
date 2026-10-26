// Applause components and Widget elements need a DOM; their pending module
// loads and async UI chains keep the budgets they had in their Apps.
if (typeof window !== 'undefined') {
  const { configure } = await import('@testing-library/react');
  const { afterAll, vi } = await import('vitest');

  // ApplauseCoreBoundary cancels activation on unmount, but its pending module
  // import must finish before this file's jsdom environment is torn down.
  afterAll(() => vi.dynamicImportSettled());

  // The 1s testing-library default assumes an idle machine; under the parallel
  // turbo gate jsdom forks are CPU-starved and legitimate async chains exceed it.
  configure({ asyncUtilTimeout: 10_000 });
}

export {};
