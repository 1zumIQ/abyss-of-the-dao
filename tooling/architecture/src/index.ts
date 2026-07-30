import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatRuntimeEnvValidationFailure,
  validateRuntimeEnvironment,
} from '../../../apps/wiki/tooling/runtime/validate-runtime-env';
import { extractCssContractBaseline } from './css-contract';
import { extractGeneratedCatalogBaseline } from './generated-catalog';
import { withTemporaryNextBuild } from './next-build';
import { extractPublicAssetsBaseline } from './public-assets';
import { extractRedisScriptsBaseline } from './redis-scripts';
import { extractRoutesBaseline } from './routes';
import {
  compareArchitectureBaselines,
  toJsonValue,
  updateArchitectureBaselines,
  type ArchitectureBaselines,
} from './shared';
import { buildTemporaryWidgetArtifacts } from './widget-artifacts';
import { extractWidgetContractBaseline } from './widget-contract';

const monorepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BASELINE_SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const BASELINE_HMAC_SECRET = Buffer.alloc(32, 7).toString('base64');

export type ExtractArchitectureBaselinesOptions = {
  projectRoot?: string;
  buildDir?: string;
  buildEnvironment?: Readonly<Record<string, string | undefined>>;
};

export function createArchitectureBaselineEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string | undefined> {
  return {
    ...environment,
    VERCEL_ENV: 'development',
    DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel',
    DAOYUAN_AUTH_SESSION_SECRET: BASELINE_SESSION_SECRET,
    DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
    DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
    DAOYUAN_DISCORD_CLIENT_SECRET: 'architecture-baseline-discord-secret',
    APPLAUSE_IP_HMAC_SECRET: BASELINE_HMAC_SECRET,
    KV_REST_API_URL: 'https://architecture-baseline-redis.invalid',
    KV_REST_API_TOKEN: 'architecture-baseline-redis-token',
    NEXT_PUBLIC_SITE_URL: 'https://architecture-baseline.invalid',
    NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://assets.architecture-baseline.invalid',
    DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
    DAOYUAN_SCRIPTS_ZONE_ENABLED: 'false',
  };
}

export async function extractArchitectureBaselines(
  options: ExtractArchitectureBaselinesOptions = {},
): Promise<ArchitectureBaselines> {
  const projectRoot = path.resolve(options.projectRoot ?? monorepoRoot);
  const wikiRoot = path.join(projectRoot, 'apps/wiki');
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-architecture-baselines-'));
  try {
    const extractFromBuild = async (buildDir: string): Promise<ArchitectureBaselines> => {
      const routes = extractRoutesBaseline(wikiRoot, buildDir);
      const generatedRoot = path.join(temporaryRoot, 'generated');
      const generatedCatalog = await extractGeneratedCatalogBaseline(projectRoot, generatedRoot);
      const widgetBuild = await buildTemporaryWidgetArtifacts(
        projectRoot,
        generatedRoot,
        path.join(temporaryRoot, 'widget'),
      );
      return {
        routes,
        publicAssets: extractPublicAssetsBaseline(projectRoot, generatedRoot, widgetBuild),
        widgetContract: extractWidgetContractBaseline(projectRoot, widgetBuild),
        generatedCatalog,
        redisScripts: extractRedisScriptsBaseline(),
        cssContract: extractCssContractBaseline(wikiRoot, buildDir),
      } satisfies ArchitectureBaselines;
    };

    if (options.buildDir !== undefined) return extractFromBuild(options.buildDir);
    return withTemporaryNextBuild(
      wikiRoot,
      options.buildEnvironment ?? process.env,
      extractFromBuild,
    );
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

type CliOptions = {
  update: boolean;
  buildDir?: string;
  help: boolean;
};

export function parseArchitectureBaselineArgs(args: string[]): CliOptions {
  const options: CliOptions = { update: false, help: false };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]!;
    if (argument === '--update') options.update = true;
    else if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--build-dir') {
      const value = args[index + 1];
      if (!value) throw new Error('Missing value for --build-dir.');
      options.buildDir = value;
      index += 1;
    } else if (argument.startsWith('--build-dir=')) {
      const value = argument.slice('--build-dir='.length);
      if (!value) throw new Error('Missing value for --build-dir.');
      options.buildDir = value;
    } else {
      throw new Error(`Unknown architecture baseline argument: ${argument}`);
    }
  }
  return options;
}

async function main(): Promise<void> {
  const options = parseArchitectureBaselineArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: pnpm validate:architecture-baselines [--build-dir PATH] [--update]');
    return;
  }
  const projectRoot = monorepoRoot;
  const buildEnvironment = createArchitectureBaselineEnvironment();
  const issues = validateRuntimeEnvironment(buildEnvironment);
  if (issues.length > 0) throw new Error(formatRuntimeEnvValidationFailure(issues));
  const actual = await extractArchitectureBaselines({
    projectRoot,
    ...(options.buildDir === undefined ? {} : { buildDir: options.buildDir }),
    buildEnvironment,
  });
  // Force one final serializability pass before either comparison or any write.
  for (const [name, baseline] of Object.entries(actual)) actual[name as keyof ArchitectureBaselines] = toJsonValue(baseline);
  if (options.update) {
    updateArchitectureBaselines(projectRoot, actual);
    console.log('Updated architecture baselines from fresh, temporary extraction outputs.');
    return;
  }
  compareArchitectureBaselines(projectRoot, actual);
  console.log('Architecture baselines match fresh extraction outputs.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Architecture baseline validation failed.');
    process.exitCode = 1;
  });
}
