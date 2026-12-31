import * as Data from 'effect/Data';
import type * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * A lazily loaded part of the page did not load. Every action that needs the
 * part meets the same failure, so it names the part, never the generated
 * chunk; the browser's own error, with its URL, stays the cause.
 */
export class ClientModuleLoadError extends Data.TaggedError('ClientModuleLoadError')<{
  readonly component: string;
  readonly reason: 'module-load-failed';
  readonly cause: unknown;
}> {
  override readonly message = `The page part "${this.component}" could not be loaded`;
}

/** Imports a page part: `importClientModule('preview_session', () => import('./create-session'))`. */
export function importClientModule<Module>(
  component: string,
  load: () => Promise<Module>,
): Effect.Effect<Module, ClientModuleLoadError> {
  return portStep(load, (cause) => new ClientModuleLoadError({ component, reason: 'module-load-failed', cause }));
}
