import { z } from 'zod';
import type { WorkshopFailureEnvironment } from './contract';

const sentryDsnSchema = z.string().max(2_048).refine((value) => {
  try {
    const url = new URL(value);
    const pathParts = url.pathname.split('/').filter(Boolean);
    const projectId = pathParts.at(-1);
    return url.protocol === 'https:'
      && /^[A-Za-z0-9_]+$/u.test(url.username)
      && url.password === ''
      && url.search === ''
      && url.hash === ''
      && !value.includes('?')
      && !value.includes('#')
      && url.toString() === value
      && projectId !== undefined
      && /^\d+$/u.test(projectId);
  } catch {
    return false;
  }
}, 'Invalid Sentry DSN');

function parseSentryDsn(value: unknown): string | null {
  try {
    const parsed = sentryDsnSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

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
      ?? environment.VERCEL_ENV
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
  if (environment.DAOYUAN_WORKSHOP_SENTRY_ENABLED !== 'true') return null;
  return parseSentryDsn(environment.SENTRY_DSN);
}

export function readWorkshopBrowserSentryDsn(
  enabled: string | undefined,
  dsn: string | undefined,
): string | null {
  if (enabled !== 'true') return null;
  return parseSentryDsn(dsn);
}
