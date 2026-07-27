import fs from 'node:fs';
import {
  buildScriptAssets,
  getScriptOutputPaths,
  type ScriptReleaseManifest,
} from '../../../apps/scripts/tooling/build-script-assets';

export type WidgetArtifactBuild = {
  outputRoot: string;
  channelRoot: string;
  manifest: ScriptReleaseManifest;
};

const ARCHITECTURE_BASELINE_DYMOD_PUBLIC_KEY_REGISTRY = Object.freeze({
  schemaVersion: 1,
  data: Object.freeze({
    trustDomain: 'production',
    keys: Object.freeze({
      'architecture-baseline': Object.freeze({
        algorithm: 'Ed25519',
        format: 'raw',
        encoding: 'base64url',
        value: 'A'.repeat(43),
      }),
    }),
  }),
});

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
      channel: 'prod',
      releaseId: 'architecture-baseline',
      gitSha: 'architecture-baseline',
      canonicalOrigin: 'https://architecture-baseline.invalid',
      assetOrigin: 'https://assets.architecture-baseline.invalid',
      appOrigin: 'https://app.architecture-baseline.invalid',
      dymodPublicKeyRegistry:
        ARCHITECTURE_BASELINE_DYMOD_PUBLIC_KEY_REGISTRY,
      now: () => new Date('2000-01-01T00:00:00.000Z'),
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : 'Unknown widget build failure';
    throw new Error(
      `Temporary widget asset build failed: ${message}`,
      { cause: error },
    );
  }
  return {
    outputRoot,
    channelRoot: getScriptOutputPaths(outputRoot, 'prod').channelRoot,
    manifest,
  };
}
