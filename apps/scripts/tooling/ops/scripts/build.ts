import path from 'node:path';

import { defineOperation } from '@daoyuan/cli/operation';
import { scriptsBuildContract } from '@daoyuan/ops-cli/contracts/scripts';

import { buildScriptAssets, getScriptOutputPaths } from '../../build/build-script-assets';
import { readScriptsToolingEnv, scriptsToolingEnvMode } from '../../env/load-env';

export default defineOperation(scriptsBuildContract, async ({ channel }, context) => {
  const manifest = await context.steps.run('build-script-assets', () => buildScriptAssets({
    outputRoot: context.workspaceRoot,
    channel,
    environment: readScriptsToolingEnv(context.environment, {
      mode: scriptsToolingEnvMode(channel),
      projectRoot: context.workspaceRoot,
    }),
  }));
  const artifactPath = await context.artifacts.writeJson('manifest.json', manifest);
  return {
    status: 'passed',
    artifactPath,
    data: {
      channel: manifest.channel,
      releaseId: manifest.releaseId,
      generatedAt: manifest.generatedAt,
      assetOrigin: manifest.assetOrigin,
      appOrigin: manifest.appOrigin,
      outputDirectory: path.relative(context.repositoryRoot, getScriptOutputPaths(context.workspaceRoot, channel).channelRoot),
    },
  };
});
