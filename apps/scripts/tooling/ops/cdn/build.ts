import path from 'node:path';

import { defineOperation } from '@daoyuan/cli/operation';

import { buildScriptAssets, getScriptOutputPaths } from '../../build-script-assets';
import { readScriptsToolingEnv } from '../../load-env';
import { cdnBuildContract } from './contract';

export default defineOperation(cdnBuildContract, async ({ channel }, context) => {
  const manifest = await context.steps.run('build-script-assets', () => buildScriptAssets({
    outputRoot: context.workspaceRoot,
    channel,
    environment: readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot }),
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
