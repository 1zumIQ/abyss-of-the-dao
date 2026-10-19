'use client';
import { useRef, useState } from 'react';

/**
 * `current`: the committed result's projections are loaded or loading.
 * `stale`: a refresh failed after the commit. `reloaded`: a manual reload
 * succeeded after a stale refresh.
 */
export type ReviewCommandProjection = 'current' | 'stale' | 'reloaded';

export type ReviewCommandState<Action extends string> =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'pending'; action: Action }>
  | Readonly<{ status: 'failed'; action: Action; error: unknown }>
  | Readonly<{
    status: 'committed';
    action: Action;
    projection: ReviewCommandProjection;
    refreshing: boolean;
  }>;

export type ReviewCommandSubmission =
  | Readonly<{ status: 'ignored' | 'committed' }>
  | Readonly<{ status: 'failed'; error: unknown }>;

/**
 * Owns one reviewer command from submission through projection refresh.
 * A committed command is final: a later projection GET failure only marks the
 * view stale and never makes the command submittable again.
 */
export function useReviewCommand<Action extends string>(options: Readonly<{
  disabled: boolean;
  refreshProjections: () => Promise<unknown>;
}>) {
  const inFlight = useRef(false);
  const [state, setState] = useState<ReviewCommandState<Action>>({ status: 'idle' });

  async function refreshed(): Promise<boolean> {
    try {
      await options.refreshProjections();
      return true;
    } catch {
      return false;
    }
  }

  async function submit(
    action: Action,
    send: () => Promise<unknown>,
  ): Promise<ReviewCommandSubmission> {
    if (options.disabled || inFlight.current || state.status === 'committed') {
      return { status: 'ignored' };
    }
    inFlight.current = true;
    setState({ status: 'pending', action });
    try {
      await send();
    } catch (error) {
      inFlight.current = false;
      setState({ status: 'failed', action, error });
      return { status: 'failed', error };
    }
    setState({ status: 'committed', action, projection: 'current', refreshing: true });
    const projection = await refreshed() ? 'current' : 'stale';
    inFlight.current = false;
    setState({ status: 'committed', action, projection, refreshing: false });
    return { status: 'committed' };
  }

  async function reloadCommitted(): Promise<void> {
    if (state.status !== 'committed' || state.refreshing) return;
    const committed = state;
    setState({ ...committed, refreshing: true });
    setState({
      ...committed,
      projection: await refreshed() ? 'reloaded' : 'stale',
      refreshing: false,
    });
  }

  function dismissFailure(): void {
    setState((current) => (current.status === 'failed' ? { status: 'idle' } : current));
  }

  return { state, submit, reloadCommitted, dismissFailure };
}
