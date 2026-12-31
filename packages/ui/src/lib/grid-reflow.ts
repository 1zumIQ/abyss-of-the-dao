import * as Effect from 'effect/Effect';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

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

/** Two animation frames: the layout frame a ResizeObserver reports in has passed. */
const nextLayoutFrame = Effect.callback<void>((resume) => {
  let frame = window.requestAnimationFrame(() => {
    frame = window.requestAnimationFrame(() => resume(Effect.void));
  });
  return Effect.sync(() => window.cancelAnimationFrame(frame));
});

function settleLayout(): Effect.Effect<void> {
  return Effect.suspend(() => {
    if (layoutPreparers.size > 0) {
      for (const prepare of layoutPreparers) prepare();
      return Effect.void;
    }
    // ResizeObserver-driven virtualizers need a layout frame before the new
    // snapshot; a page that paints no frames (a background tab) waits 100 ms.
    return Effect.raceFirst(nextLayoutFrame, Effect.sleep(100));
  });
}

/** Call with a synchronous UI commit (React callers use flushSync). Returns the transition, or nothing when it ran instantly. */
export function animateGridReflow(update: () => void): ViewTransition | undefined {
  if (
    typeof document === 'undefined'
    || typeof document.startViewTransition !== 'function'
    || prefersReducedMotion()
  ) {
    update();
    return undefined;
  }
  activeTransition?.skipTransition();
  document.documentElement.classList.add('is-grid-reflow');
  const transition = document.startViewTransition(() => runPromise(
    Effect.andThen(Effect.sync(update), settleLayout()),
  ));
  activeTransition = transition;
  // An interrupted transition must never interrupt navigation or leave the page frozen.
  fork(awaitPort(transition.ready).pipe(
    // `ready` rejects when the transition is skipped or cannot animate; the update still applies, and an update that threw also rejects `finished`, which reports it.
    Effect.ignore,
  ));
  fork(awaitPort(transition.finished).pipe(
    Effect.ensuring(Effect.sync(() => {
      if (activeTransition !== transition) return;
      activeTransition = undefined;
      if (!isGridReflowActive()) document.documentElement.classList.remove('is-grid-reflow');
    })),
    // `finished` rejects only when the update itself threw: a defect of the caller's commit.
    Effect.catch((error) => Effect.sync(() => reportDefect(error))),
  ));
  return transition;
}
