let activeTransition: ViewTransition | undefined;
let liveReflows = 0;
const layoutPreparers = new Set<() => void>();

/** Keep layout-driven scroll changes from hiding navigation during live motion. */
export function holdGridReflow(): () => void {
  liveReflows += 1;
  document.documentElement.classList.add('is-grid-reflow');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    liveReflows -= 1;
    if (!isGridReflowActive()) document.documentElement.classList.remove('is-grid-reflow');
  };
}

/** Virtual layouts must commit their measurements before the new snapshot. */
export function registerGridReflowLayout(prepare: () => void): () => void {
  layoutPreparers.add(prepare);
  return () => { layoutPreparers.delete(prepare); };
}

/** Layout-driven scroll corrections are not user scroll intent. */
export function isGridReflowActive(): boolean {
  return activeTransition !== undefined || liveReflows > 0;
}

/** Stable CSS identifiers let cards retain their identity across regrouped rows. */
export function gridItemTransitionName(scope: string, key: string): string {
  return `${scope}-${Array.from(key, (character) => character.codePointAt(0)!.toString(36)).join('-')}`;
}

function settleLayout(): Promise<void> {
  if (layoutPreparers.size > 0) {
    for (const prepare of layoutPreparers) prepare();
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    // ResizeObserver-driven virtualizers need a layout frame before the new snapshot.
    const timeout = window.setTimeout(resolve, 100);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      window.clearTimeout(timeout);
      resolve();
    }));
  });
}

/** Call with a synchronous UI commit (React callers use flushSync). Returns the transition, or nothing when it ran instantly. */
export function animateGridReflow(update: () => void): ViewTransition | undefined {
  if (
    typeof document === 'undefined'
    || typeof document.startViewTransition !== 'function'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    update();
    return undefined;
  }
  activeTransition?.skipTransition();
  document.documentElement.classList.add('is-grid-reflow');
  const transition = document.startViewTransition(async () => {
    update();
    await settleLayout();
  });
  activeTransition = transition;
  // An interrupted transition must never interrupt navigation or leave the page frozen.
  void transition.ready.catch(() => undefined);
  void transition.finished.finally(() => {
    if (activeTransition !== transition) return;
    activeTransition = undefined;
    if (!isGridReflowActive()) document.documentElement.classList.remove('is-grid-reflow');
  }).catch(() => undefined);
  return transition;
}
