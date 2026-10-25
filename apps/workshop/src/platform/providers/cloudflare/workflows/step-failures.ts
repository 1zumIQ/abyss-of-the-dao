import 'server-only';

/** Step failures one Workflow run has already reported at error level. */
export type ReportedStepFailures = Readonly<{
  add: (error: unknown) => void;
  has: (error: unknown) => boolean;
}>;

/**
 * Workflows serializes a step's thrown error, so the run-level catch receives a
 * different object than the step attempt reported. Name and message identify
 * that same failure without hiding a later, distinct one.
 */
function stepFailureKey(error: unknown): string | null {
  return error instanceof Error ? `${error.name}\u0000${error.message}` : null;
}

export function createReportedStepFailures(): ReportedStepFailures {
  const keys = new Set<string>();
  return {
    add: (error) => {
      const key = stepFailureKey(error);
      if (key !== null) keys.add(key);
    },
    has: (error) => {
      const key = stepFailureKey(error);
      return key !== null && keys.has(key);
    },
  };
}
