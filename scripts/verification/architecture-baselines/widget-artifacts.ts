import fs from 'node:fs';
import {
  buildScriptAssets,
  getScriptOutputPaths,
  type ScriptReleaseManifest,
} from '../../build-script-assets';

export type WidgetArtifactBuild = {
  outputRoot: string;
  channelRoot: string;
  manifest: ScriptReleaseManifest;
};

export async function buildTemporaryWidgetArtifacts(
  projectRoot: string,
  datasetRoot: string,
  outputRoot: string,
): Promise<WidgetArtifactBuild> {
  fs.rmSync(outputRoot, { recursive: true, force: true });
  fs.mkdirSync(outputRoot, { recursive: true });
  let manifest: ScriptReleaseManifest;
  try {
    manifest = await buildScriptAssets({
      outputRoot,
      datasetRoot,
      summaryRoot: projectRoot,
      channel: 'prod',
      releaseId: 'architecture-baseline',
      gitSha: 'architecture-baseline',
      canonicalOrigin: 'https://architecture-baseline.invalid',
      assetOrigin: 'https://assets.architecture-baseline.invalid',
      appOrigin: 'https://app.architecture-baseline.invalid',
      now: () => new Date('2000-01-01T00:00:00.000Z'),
    });
  } catch {
    throw new Error('Temporary widget asset build failed. Run pnpm build:script separately for diagnostics.');
  }
  return {
    outputRoot,
    channelRoot: getScriptOutputPaths(outputRoot, 'prod').channelRoot,
    manifest,
  };
}
