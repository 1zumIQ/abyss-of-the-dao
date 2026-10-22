'use client';

import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';

/**
 * Whether this deployment can send browser diagnostics once the user opts in.
 * Client code reads it here instead of checking the public variables itself.
 */
export function isWikiBrowserReportingAvailable(): boolean {
  return readEnabledSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;
}
