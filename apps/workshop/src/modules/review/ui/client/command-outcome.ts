'use client';

export type ReviewCommandOutcome<Result> =
  | Readonly<{ status: 'committed'; value: Result }>
  | Readonly<{ status: 'failed'; error: unknown }>;

export type ReviewProjectionRefreshOutcome =
  | Readonly<{ status: 'refreshed' }>
  | Readonly<{ status: 'failed'; error: unknown }>;

/**
 * Keeps the durable command result separate from best-effort projection
 * refreshes. Callers must never turn a later GET failure into a failed command.
 */
export async function executeReviewCommand<Result>(
  command: () => Promise<Result>,
): Promise<ReviewCommandOutcome<Result>> {
  try {
    return Object.freeze({ status: 'committed', value: await command() });
  } catch (error) {
    return Object.freeze({ status: 'failed', error });
  }
}

export async function refreshReviewProjection(
  refresh: () => Promise<unknown>,
): Promise<ReviewProjectionRefreshOutcome> {
  try {
    await refresh();
    return Object.freeze({ status: 'refreshed' });
  } catch (error) {
    return Object.freeze({ status: 'failed', error });
  }
}
