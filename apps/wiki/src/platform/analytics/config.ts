import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';
import { z } from 'zod';

export const CLOUDFLARE_WEB_ANALYTICS_TOKEN_VARIABLE =
  'CLOUDFLARE_WEB_ANALYTICS_TOKEN' as const;

const cloudflareWebAnalyticsTokenSchema = z.string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/u);

export type CloudflareWebAnalyticsConfig = Readonly<{
  token: string | null;
  invalidVariables: readonly (typeof CLOUDFLARE_WEB_ANALYTICS_TOKEN_VARIABLE)[];
}>;

export function parseCloudflareWebAnalyticsConfig(
  env: Readonly<Record<string, string | undefined>>,
): CloudflareWebAnalyticsConfig {
  const environment = resolveRuntimeEnvironment(env).environment;
  const token = cloudflareWebAnalyticsTokenSchema.safeParse(
    env[CLOUDFLARE_WEB_ANALYTICS_TOKEN_VARIABLE],
  );
  const required = environment === 'preview' || environment === 'production';
  return {
    token: token.success ? token.data : null,
    invalidVariables: required && !token.success
      ? [CLOUDFLARE_WEB_ANALYTICS_TOKEN_VARIABLE]
      : [],
  };
}
