import { readHostFailureReason } from './report';

type FailureTallyRow = Readonly<{ step: string; reason: string; count: number }>;

export type FailureTally = Readonly<{
  /** Counts one failed step; `step` is a fixed label. */
  add(step: string, cause: unknown): void;
  /** The failures counted so far, steps and reasons only: names and content stay out. */
  rows(): readonly FailureTallyRow[];
  /** The first failure, which a failed operation keeps as its cause. */
  first(): unknown;
}>;

/** What went wrong in work that goes on after a failed item, such as a read of every card. */
export function createFailureTally(): FailureTally {
  const counted = new Map<string, FailureTallyRow>();
  const causes: unknown[] = [];
  return Object.freeze({
    add(step: string, cause: unknown) {
      if (causes.length === 0) causes.push(cause);
      const reason = readHostFailureReason(cause);
      const key = `${step} ${reason}`;
      counted.set(key, { step, reason, count: (counted.get(key)?.count ?? 0) + 1 });
    },
    rows: () => [...counted.values()],
    first: () => causes[0],
  });
}
