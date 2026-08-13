import { z } from 'zod';

const sentryDsnSchema = z.url().max(2_048).superRefine((value, context) => {
  const url = new URL(value);
  if (
    url.protocol !== 'https:'
    || url.username.length === 0
    || url.password !== ''
    || url.search !== ''
    || url.hash !== ''
  ) {
    context.addIssue({ code: 'custom', message: 'Invalid Sentry DSN' });
  }
});

export function readWorkshopSentryDsn(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  if (environment.DAOYUAN_WORKSHOP_SENTRY_ENABLED !== 'true') return null;
  const parsed = sentryDsnSchema.safeParse(environment.SENTRY_DSN);
  return parsed.success ? parsed.data : null;
}

export function readWorkshopBrowserSentryDsn(
  enabled: string | undefined,
  dsn: string | undefined,
): string | null {
  if (enabled !== 'true') return null;
  const parsed = sentryDsnSchema.safeParse(dsn);
  return parsed.success ? parsed.data : null;
}

