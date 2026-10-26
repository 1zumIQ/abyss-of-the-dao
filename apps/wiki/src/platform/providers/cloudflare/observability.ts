import 'server-only';

import { cloudflareServerSentryOptions } from '@daoyuan/monitoring/cloudflare-sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import type { CloudflareOptions } from '@sentry/cloudflare';

import { sanitizeWikiSentryEvent } from '@daoyuan/wiki-observability/sentry-event';

/**
 * The server reporter needs both Worker variables: `DAOYUAN_WIKI_SENTRY_ENABLED=true`
 * and a valid `SENTRY_DSN` (the Workshop project's).
 */
export function wikiCloudflareSentryOptions(environment: unknown): CloudflareOptions {
  const variables = typeof environment === 'object' && environment !== null
    ? environment as Readonly<Record<string, string | undefined>>
    : {};
  return cloudflareServerSentryOptions(
    readEnabledSentryDsn(variables.DAOYUAN_WIKI_SENTRY_ENABLED, variables.SENTRY_DSN),
    { environment: variables.DAOYUAN_ENVIRONMENT ?? 'unknown', beforeSend: sanitizeWikiSentryEvent },
  );
}
