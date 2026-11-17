/**
 * The layout history tracker records session positions in history.state during
 * pushState, replaceState and popstate. Back actions use the marker to restore
 * scroll and filters within the session, or fall back to ordinary navigation.
 * These helpers are pure and have no runtime dependencies.
 */

const SESSION_HISTORY_STATE_KEY = '__daoyuanWorkshopDraftHistory';

export type SessionHistoryMarker = Readonly<{
  sessionId: string;
  position: number;
}>;

export function sessionHistoryMarker(state: unknown): SessionHistoryMarker | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const value = (state as Record<string, unknown>)[SESSION_HISTORY_STATE_KEY];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<SessionHistoryMarker>;
  if (
    typeof candidate.sessionId !== 'string'
    || candidate.sessionId.length === 0
    || !Number.isSafeInteger(candidate.position)
    || (candidate.position as number) < 0
  ) return null;
  return {
    sessionId: candidate.sessionId,
    position: candidate.position as number,
  };
}

export function withSessionHistoryMarker(
  state: unknown,
  marker: SessionHistoryMarker,
): unknown {
  // History accepts arbitrary structured-cloneable values. Object states
  // (including the router's own metadata) are augmented. An absent state, as
  // written by shallow URL updates such as nuqs, has no meaning of its own and
  // carries only the marker; routers already replace it with their own object,
  // which would otherwise drop the session position. Primitive and array states
  // stay unchanged so instrumentation never alters their native meaning.
  if (state === null || state === undefined) return { [SESSION_HISTORY_STATE_KEY]: marker };
  if (typeof state !== 'object' || Array.isArray(state)) return state;
  return {
    ...(state as Record<string, unknown>),
    [SESSION_HISTORY_STATE_KEY]: marker,
  };
}

export function sessionHistoryMarkersEqual(
  left: SessionHistoryMarker | null,
  right: SessionHistoryMarker | null,
): boolean {
  return left !== null
    && right !== null
    && left.sessionId === right.sessionId
    && left.position === right.position;
}

export function sessionHistoryTraversalDelta(
  origin: SessionHistoryMarker | null,
  destination: SessionHistoryMarker | null,
): number | null {
  if (!origin || !destination || origin.sessionId !== destination.sessionId) return null;
  return destination.position - origin.position;
}
