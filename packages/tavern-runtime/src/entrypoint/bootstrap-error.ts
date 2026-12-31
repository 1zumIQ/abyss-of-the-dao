import { brandWorkshopTavernFailure } from '../host-operations/errors';

/** Local bootstrap diagnostics; never persisted or sent across the bridge. */
export class WorkshopBootstrapError extends Error {
  readonly _tag = 'WorkshopBootstrapError';

  constructor(
    readonly reason: WorkshopBootstrapFailureReason,
    message: string,
    readonly capability?: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopBootstrapError';
    brandWorkshopTavernFailure(this, reason);
  }
}

export type WorkshopBootstrapFailureReason =
  | 'browser-capabilities-missing'
  | 'helper-api-missing' | 'host-api-missing' | 'host-unavailable' | 'context-unavailable'
  | 'character-refresh-unavailable' | 'character-refresh-load-failed' | 'character-refresh-timeout'
  | 'controller-load-failed' | 'controller-timeout' | 'public-api-conflict' | 'public-api-publication-failed'
  | 'button-api-missing' | 'slash-command-unavailable' | 'slash-command-registration-failed';
