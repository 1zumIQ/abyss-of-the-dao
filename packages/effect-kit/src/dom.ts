import * as Effect from 'effect/Effect';
import type * as Scope from 'effect/Scope';

/**
 * Listens until the enclosing scope closes. The listener is removed on every
 * exit, including interruption, so no handler outlives its owner.
 */
export function listen<Event_ extends Event = Event>(
  target: EventTarget,
  type: string,
  handler: (event: Event_) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope> {
  const listener = handler as EventListener;
  return Effect.acquireRelease(
    Effect.sync(() => { target.addEventListener(type, listener, options); }),
    () => Effect.sync(() => { target.removeEventListener(type, listener, options); }),
  );
}

/** Completes with the next matching event; interrupting it removes the listener. */
export function nextEvent<Event_ extends Event = Event>(
  target: EventTarget,
  type: string,
  accept: (event: Event_) => boolean = () => true,
): Effect.Effect<Event_> {
  return Effect.callback<Event_>((resume) => {
    const listener = (event: Event): void => {
      if (!accept(event as Event_)) return;
      target.removeEventListener(type, listener);
      resume(Effect.succeed(event as Event_));
    };
    target.addEventListener(type, listener);
    return Effect.sync(() => { target.removeEventListener(type, listener); });
  });
}
