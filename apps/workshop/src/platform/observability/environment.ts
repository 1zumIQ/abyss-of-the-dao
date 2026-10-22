import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { z } from 'zod';
import type { WorkshopFailureEnvironment } from './contract';

const failureEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
  'test',
]);

export function readWorkshopFailureEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopFailureEnvironment {
  try {
    const candidate = environment.DAOYUAN_ENVIRONMENT
      ?? environment.NODE_ENV;
    const parsed = failureEnvironmentSchema.safeParse(candidate);
    return parsed.success ? parsed.data : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function readWorkshopSentryDsn(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  return readEnabledSentryDsn(
    environment.DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    environment.SENTRY_DSN,
  );
}

/**
 * Whether this deployment can send browser diagnostics once the user opts in.
 * Client code reads it here instead of checking the public variables itself.
 */
export function isWorkshopBrowserReportingAvailable(): boolean {
  return readEnabledSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;
}
