import { parseCloudflareWebAnalyticsConfig } from '@/platform/analytics/config';

const CLOUDFLARE_WEB_ANALYTICS_BEACON_URL =
  'https://static.cloudflareinsights.com/beacon.min.js';

export function CloudflareWebAnalytics({
  env = process.env,
}: {
  env?: Readonly<Record<string, string | undefined>>;
}) {
  const { token } = parseCloudflareWebAnalyticsConfig(env);
  if (!token) return null;

  return (
    <script
      defer
      src={CLOUDFLARE_WEB_ANALYTICS_BEACON_URL}
      data-cf-beacon={JSON.stringify({ token })}
    />
  );
}
