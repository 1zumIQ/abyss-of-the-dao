'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export type MarkdownRenderer = typeof import('@daoyuan/term-popover/body/renderer');

let loaded: MarkdownRenderer | undefined;

export function loadMarkdownRenderer(): Promise<MarkdownRenderer> {
  return runPromise(portStep(() => import('@daoyuan/term-popover/body/renderer')).pipe(
    Effect.tap((renderer) => Effect.sync(() => { loaded = renderer; })),
  ));
}

export const loadedMarkdownRenderer = (): MarkdownRenderer | undefined => loaded;

/** Loads the parser ahead of the body or copy that needs it, and settles whether or not it arrived. */
export function preloadMarkdownRenderer(): Promise<void> {
  return runPromise(loaded ? Effect.void : portStep(loadMarkdownRenderer).pipe(
    // The body that needs the renderer loads it again and reports its failure.
    Effect.ignore,
  ));
}
