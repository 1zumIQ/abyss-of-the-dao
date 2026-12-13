import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsBuildContract } from './contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(scriptsBuildContract, Effect.fn('ops-cli.scripts.build')(function* ({ channel }, context) {
  const { manifest, outputDirectory } = yield* step(context, 'build-script-assets', portStep(() => (
    context.subject.provision.build(channel, provisionContext(context))
  )));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('manifest.json', manifest));
  return {
    status: 'passed',
    artifactPath,
    data: {
      channel: manifest.channel,
      releaseId: manifest.releaseId,
      generatedAt: manifest.generatedAt,
      assetOrigin: manifest.assetOrigin,
      appOrigin: manifest.appOrigin,
      outputDirectory,
    },
  };
}));
