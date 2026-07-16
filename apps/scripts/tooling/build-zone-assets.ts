import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SCRIPT_CHANNELS,
  buildScriptAssets,
  getScriptOutputPaths,
  type BuildScriptAssetsOptions,
} from './build-script-assets';
import { loadScriptsToolingEnv } from './load-env';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type ScriptAssetBuilder = (options: BuildScriptAssetsOptions) => Promise<unknown>;

export type BuildZoneAssetsOptions = {
  enabled?: boolean;
  buildAssets?: ScriptAssetBuilder;
  log?: (message: string) => void;
  outputRoot?: string;
};

async function buildChannels(
  buildAssets: ScriptAssetBuilder,
  outputRoot?: string,
): Promise<void> {
  for (const channel of SCRIPT_CHANNELS) {
    await buildAssets({
      channel,
      ...(outputRoot ? { outputRoot } : {}),
    });
  }
}

function removeMaterializedChannelAssets(outputRoot: string): void {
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
  log = console.log,
  outputRoot,
}: BuildZoneAssetsOptions = {}): Promise<void> {
  if (enabled) {
    log('[scripts-zone] enabled; building deployable test assets');
    await buildChannels(buildAssets, outputRoot);
    return;
  }

  const validationRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-scripts-zone-'));
  log('[scripts-zone] disabled; validating test assets without materializing deployment assets');
  try {
    await buildChannels(buildAssets, validationRoot);
    removeMaterializedChannelAssets(outputRoot ?? projectRoot);
  } finally {
    fs.rmSync(validationRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  loadScriptsToolingEnv();
  await buildZoneAssets();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
