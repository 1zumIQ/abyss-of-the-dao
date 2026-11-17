import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';
import {
  parseDiscordOAuthRuntimeConfigSchema,
} from '@daoyuan/auth/wiki/config';
import { parseCloudflareWebAnalyticsConfig } from '@/platform/analytics/config';
import { parseAssetOriginConfig } from '@/platform/assets/config';
import { parseWikiDatasetSourceConfig } from '@/platform/datasets/config';
import { parseFontOriginConfig } from '@/platform/fonts/config';
import { parseRedisRestConfigSchema } from '@daoyuan/redis/config';
import { AGENT_FRIENDLY_ENV_KEY, parseAgentFriendlyEnabled } from '#publishing/agent-friendly';

export type RuntimeEnvValidationIssue = Readonly<{
  category: 'Analytics' | 'Assets' | 'Auth' | 'Applause' | 'Catalog' | 'Fonts' | 'Publishing' | 'Redis';
  variable: string;
}>;

export function validateRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): readonly RuntimeEnvValidationIssue[] {
  const provider = resolvePlatformProvider(env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  const auth = parseDiscordOAuthRuntimeConfigSchema(env);
  const analytics = provider === 'cloudflare'
    ? parseCloudflareWebAnalyticsConfig(env)
    : { invalidVariables: [] };
  const assets = parseAssetOriginConfig(
    env,
    provider === 'cloudflare'
      ? 'DAOYUAN_ASSET_ORIGIN'
      : 'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
  );
  const fonts = parseFontOriginConfig(
    env,
    provider === 'cloudflare'
      ? 'DAOYUAN_FONT_ORIGIN'
      : 'NEXT_PUBLIC_FONT_CDN_BASE_URL',
  );
  const applause = parseConsumerSubjectRuntimeConfigSchema(env);
  const redis = parseRedisRestConfigSchema(env);
  const datasets = parseWikiDatasetSourceConfig(env);
  return [
    ...analytics.invalidVariables.map((variable) => ({
      category: 'Analytics' as const,
      variable,
    })),
    ...assets.invalidVariables.map((variable) => ({
      category: 'Assets' as const,
      variable,
    })),
    ...fonts.invalidVariables.map((variable) => ({
      category: 'Fonts' as const,
      variable,
    })),
    ...auth.invalidVariables.map((variable) => ({ category: 'Auth' as const, variable })),
    ...applause.invalidVariables.map((variable) => ({ category: 'Applause' as const, variable })),
    ...redis.invalidVariables.map((variable) => ({ category: 'Redis' as const, variable })),
    ...datasets.invalidVariables.map((variable) => ({ category: 'Catalog' as const, variable })),
    ...(agentFriendlyValid(env) ? [] : [{ category: 'Publishing' as const, variable: AGENT_FRIENDLY_ENV_KEY }]),
  ];
}

function agentFriendlyValid(env: Readonly<Record<string, string | undefined>>): boolean {
  try {
    parseAgentFriendlyEnabled(env[AGENT_FRIENDLY_ENV_KEY]);
    return true;
  } catch {
    return false;
  }
}
