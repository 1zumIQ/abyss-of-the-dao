/**
 * Bounds of a reported failure, the one definition for every reporter: Sentry
 * clients, Workers Logs exception records, transports that carry a failure to
 * one, and operator and copyable failure text.
 */
export const REPORTED_FAILURE_LIMITS = Object.freeze({
  /**
   * Causes a report covers beyond the reported error: Sentry LinkedErrors'
   * limit. Facts read for a report come from the same errors.
   */
  causes: 5,
  /** Nesting depth of a serialized value, causes included: Sentry's `normalizeDepth`. */
  depth: 8,
  /** UTF-16 code units kept of each reported string: Sentry's `maxValueLength`. */
  textLength: 16_384,
});
