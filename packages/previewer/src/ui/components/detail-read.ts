'use client';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import * as Effect from 'effect/Effect';
import { useCallback, useState } from 'react';

/** Reports a failed read and returns its copyable report; null when a newer read replaced it. */
export type ReportReadFailure = (error: unknown) => string | null;

/** A failed read stays on screen while Retry reads again, so focus and the page keep their place. */
export type FailedRead = Readonly<{ status: 'failed'; report: string; retrying: boolean }>;

export type DetailRead<Detail> =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'ready'; detail: Detail }>
  | FailedRead;

const LOADING = { status: 'loading' } as const;

/**
 * One panel's read, kept until `key` names another. A check in progress holds it back and runs it again afterwards;
 * closing the panel or another key interrupts it and aborts its request.
 */
export function useDetailRead<Detail>(key: string, { load, reportFailure, checking, commit = update => update() }: Readonly<{
  load(signal: AbortSignal): Promise<Detail>;
  reportFailure: ReportReadFailure;
  checking: boolean;
  /** Wraps the update that shows a settled read, such as in a transition. */
  commit?(update: () => void): void;
}>): Readonly<{ read: DetailRead<Detail>; retry(): void }> {
  const [state, setState] = useState<Readonly<{ key: string; read: DetailRead<Detail> }>>({ key, read: LOADING });
  const read = state.key === key ? state.read : LOADING;
  const retry = useCallback(() => setState(current => (
    current.read.status === 'failed' ? { ...current, read: { ...current.read, retrying: true } } : current
  )), []);
  const settled = read.status === 'ready' || (read.status === 'failed' && !read.retrying);
  if (checking && read.status === 'failed' && !read.retrying) retry();

  useScopedEffect(() => (checking || settled ? undefined : Effect.tryPromise({
    try: load,
    catch: (cause) => cause,
  }).pipe(Effect.match({
    onSuccess: (detail) => commit(() => setState({ key, read: { status: 'ready', detail } })),
    onFailure: (error) => {
      const report = reportFailure(error);
      // A newer action replaced this read; the check it started reads again.
      if (report !== null) commit(() => setState({ key, read: { status: 'failed', report, retrying: false } }));
    },
  }))), [checking, key, settled]);

  return { read, retry };
}
