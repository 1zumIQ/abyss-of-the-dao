/**
 * Records a caught Worker failure with the composing App's diagnostics and
 * returns the failure ID the page reuses, or null when nothing was recorded.
 */
export type WorkshopPreviewWorkerFailureReporter = (
  error: unknown,
  context: Readonly<{ subsystem: string; operation: string }>,
) => string | null;
