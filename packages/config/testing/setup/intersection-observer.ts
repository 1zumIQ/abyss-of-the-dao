// jsdom has no IntersectionObserver. Without one, next/link's visibility hook
// falls back to an idle callback (setTimeout ~1ms) that flips link visibility
// asynchronously, so every rendered link fires a React state update outside
// act() and logs "not wrapped in act" noise. jsdom renders no layout, so an
// observer that never reports visibility is the faithful answer: links stay
// hidden, which is also what the dev-mode prefetch path expects.
//
// App-specific vitest setups opt in explicitly. The shared config
// vitest-setup cannot install this globally because the Scripts applause
// widget element relies on IntersectionObserver being undefined (falling back
// to immediate prewarm) or firing (prewarm on intersect).
export function installNeverFiringIntersectionObserver(): void {
  if (typeof IntersectionObserver !== 'undefined') return;

  class TestIntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin = '0px';
    readonly thresholds: readonly number[] = [];

    constructor(
      callback: IntersectionObserverCallback,
      _options?: IntersectionObserverInit,
    ) {
      void callback;
    }

    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: TestIntersectionObserver,
  });
}
