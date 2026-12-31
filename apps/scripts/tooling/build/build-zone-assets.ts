import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildScriptAssets,
  getScriptOutputPaths,
  type BuildScriptAssetsOptions,
} from './build-script-assets';
import { loadScriptsToolingEnv, scriptsToolingEnvMode } from '../env/load-env';
import { SCRIPT_CHANNELS, type ScriptChannel } from '../release/script-release-manifest';

const projectRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

type ScriptAssetBuilder = (options: BuildScriptAssetsOptions) => Promise<unknown>;

type BuildZoneAssetsOptions = {
  enabled?: boolean;
  buildAssets?: ScriptAssetBuilder;
  deploymentEnvironment?: string;
  log?: (message: string) => void;
  outputRoot?: string;
};

export function trustedScriptChannelForDeployment(
  deploymentEnvironment: string | undefined,
): ScriptChannel {
  if (deploymentEnvironment === 'production') return 'prod';
  if (
    deploymentEnvironment === undefined
    || deploymentEnvironment === ''
    || deploymentEnvironment === 'development'
    || deploymentEnvironment === 'preview'
  ) {
    return 'preview';
  }
  throw new Error(
    `Unsupported VERCEL_ENV for Scripts zone build: ${deploymentEnvironment}`,
  );
}

async function buildChannels(
  buildAssets: ScriptAssetBuilder,
  trustedChannel: ScriptChannel,
  outputRoot?: string,
): Promise<void> {
  for (const channel of SCRIPT_CHANNELS) {
    await buildAssets({
      channel,
      ...(channel === trustedChannel
        ? {}
        : { dymodPublicKeyRegistry: null }),
      ...(outputRoot ? { outputRoot } : {}),
    });
  }
}

function removeMaterializedChannelAssets(
  outputRoot: string,
): void {
  for (const channel of SCRIPT_CHANNELS) {
    fs.rmSync(getScriptOutputPaths(outputRoot, channel).channelRoot, {
      recursive: true,
      force: true,
    });
  }
}

export async function buildZoneAssets({
  enabled = process.env.DAOYUAN_SCRIPTS_ZONE_ENABLED === 'true',
  buildAssets = buildScriptAssets,
  deploymentEnvironment = process.env.VERCEL_ENV,
  log = console.log,
  outputRoot,
}: BuildZoneAssetsOptions = {}): Promise<void> {
  const trustedChannel = trustedScriptChannelForDeployment(
    deploymentEnvironment,
  );
  if (enabled) {
    log(
      `[scripts-zone] enabled; building deployable test assets with ${trustedChannel} trust`,
    );
    await buildChannels(buildAssets, trustedChannel, outputRoot);
    return;
  }

  const validationRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-zone-'));
  log(
    `[scripts-zone] disabled; validating test assets with ${trustedChannel} trust without materializing deployment assets`,
  );
  try {
    await buildChannels(buildAssets, trustedChannel, validationRoot);
    removeMaterializedChannelAssets(outputRoot ?? projectRoot);
  } finally {
    fs.rmSync(validationRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const deploymentEnvironment = process.env.VERCEL_ENV;
  const trustedChannel = trustedScriptChannelForDeployment(
    deploymentEnvironment,
  );
  loadScriptsToolingEnv(scriptsToolingEnvMode(trustedChannel));
  await buildZoneAssets({ deploymentEnvironment });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
