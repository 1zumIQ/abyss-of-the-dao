import type { HostOperationScope } from '@daoyuan/tavern-runtime/host-operations';

/** What an installed widget could not do; the message text and every other highlight stay. */
export type TermWidgetFailureReason =
  | 'workshop-entries-unreadable'
  | 'workshop-entries-incompatible'
  | 'workshop-origin-untrusted'
  | 'tavern-message-unreadable'
  | 'streaming-message-unreadable'
  | 'highlight-not-applied'
  | 'terms-not-stamped';

export class TermWidgetFailure extends Error {
  override readonly name = 'TermWidgetFailure';
  readonly _tag = 'TermWidgetFailure';

  constructor(readonly reason: TermWidgetFailureReason, options?: ErrorOptions) {
    super(`The term widget continued without part of its work: ${reason}.`, options);
  }
}

export type ReportTermWidgetFailure = (reason: TermWidgetFailureReason, cause: unknown) => void;

/**
 * Reports highlighting failures to the instance's reporter. One reason is
 * printed once per instance, since its cause repeats with every token.
 */
export function createTermWidgetFailureReport(instanceScope: HostOperationScope): ReportTermWidgetFailure {
  return (reason, cause) => {
    instanceScope.child('term highlighting').fail(new TermWidgetFailure(reason, { cause }));
  };
}
