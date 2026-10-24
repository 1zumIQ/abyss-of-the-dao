import type { BrowserFailureReporter } from '@daoyuan/monitoring/browser-failure-channel';

/**
 * How the fake settles each report: accepted or rejected by the destination,
 * sent without a confirming response, or not captured, as when the user has
 * not opted in.
 */
export type FakeBrowserFailureOutcome = 'accepted' | 'rejected' | 'unconfirmed' | 'not-captured';

export type FakeBrowserFailureReporter<Failure> = BrowserFailureReporter<Failure> & Readonly<{
  /** Every report, in order. */
  reports: readonly Readonly<{ failure: Failure; error: unknown }>[];
  /** Changes how later reports settle. */
  settleAs(outcome: FakeBrowserFailureOutcome): void;
}>;

/** A reporter for tests, so none builds an app's reporter interface by hand. */
export function createFakeBrowserFailureReporter<Failure>(
  outcome: FakeBrowserFailureOutcome = 'accepted',
): FakeBrowserFailureReporter<Failure> {
  const reports: { failure: Failure; error: unknown }[] = [];
  let current = outcome;
  const report: BrowserFailureReporter<Failure> = (failure, error) => {
    reports.push({ failure, error });
    return current === 'not-captured' ? undefined : Promise.resolve(current);
  };
  return Object.assign(report, {
    reports,
    settleAs(next: FakeBrowserFailureOutcome) {
      current = next;
    },
  });
}
