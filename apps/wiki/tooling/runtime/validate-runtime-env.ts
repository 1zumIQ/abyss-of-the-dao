import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import { assertCloudflarePlatform } from '@daoyuan/schema/platform-provider';
import {
  parseDiscordOAuthRuntimeConfigSchema,
} from '@daoyuan/auth/wiki/config';
import { parseCloudflareWebAnalyticsConfig } from '@/platform/analytics/config';
import { parseBareHttpOriginConfig } from '@/platform/assets/config';
import { parseRedisRestConfigSchema } from '@daoyuan/redis/config';
import { AGENT_FRIENDLY_ENV_KEY, parseAgentFriendlyEnabled } from '#publishing/agent-friendly';

export type RuntimeEnvValidationIssue = Readonly<{
  category: 'Analytics' | 'Assets' | 'Auth' | 'Applause' | 'Fonts' | 'Publishing' | 'Redis';
  variable: string;
}>;

export function validateRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): readonly RuntimeEnvValidationIssue[] {
  assertCloudflarePlatform(env, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  const auth = parseDiscordOAuthRuntimeConfigSchema(env);
  const analytics = parseCloudflareWebAnalyticsConfig(env);
  const assets = parseBareHttpOriginConfig(env, 'DAOYUAN_ASSET_ORIGIN');
  const fonts = parseBareHttpOriginConfig(env, 'DAOYUAN_FONT_ORIGIN');
  const applause = parseConsumerSubjectRuntimeConfigSchema(env);
  const redis = parseRedisRestConfigSchema(env);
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
    ...(agentFriendlyValid(env) ? [] : [{ category: 'Publishing' as const, variable: AGENT_FRIENDLY_ENV_KEY }]),
  ];
}

function agentFriendlyValid(env: Readonly<Record<string, string | undefined>>): boolean {
  try {
    parseAgentFriendlyEnabled(env[AGENT_FRIENDLY_ENV_KEY]);
    return true;
  } catch {
    // The variable is the only thing that can fail, and the caller reports its name.
    return false;
  }
}
