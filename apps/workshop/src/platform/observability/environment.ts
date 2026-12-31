import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import * as z from 'zod';
import type { WorkshopFailureEnvironment } from '@daoyuan/workshop-observability/failure/contract';

const failureEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
  'test',
]);

export function readWorkshopFailureEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopFailureEnvironment {
  const parsed = failureEnvironmentSchema.safeParse(environment.DAOYUAN_ENVIRONMENT ?? environment.NODE_ENV);
  return parsed.success ? parsed.data : 'unknown';
}

export function readWorkshopSentryDsn(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  return readEnabledSentryDsn(
    environment.DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    environment.SENTRY_DSN,
  );
}
