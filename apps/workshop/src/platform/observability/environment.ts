import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { z } from 'zod';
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
