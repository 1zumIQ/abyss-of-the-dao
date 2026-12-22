import 'server-only';

/**
 * Marks a command whose durable mutation committed, or may have, before a later
 * operation failed. Callers must preserve the command identity until they can
 * reconcile the durable result.
 */
export class WorkshopMutationOutcomeUnknownError extends Error {
  readonly _tag = 'WorkshopMutationOutcomeUnknownError';

  constructor(cause: unknown) {
    super('Workshop mutation outcome could not be presented', { cause });
    this.name = 'WorkshopMutationOutcomeUnknownError';
  }
}
