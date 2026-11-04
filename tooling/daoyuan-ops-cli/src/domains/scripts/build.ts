import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { scriptsBuildContract } from './contract';

export default defineOperation(scriptsBuildContract, async ({ channel }, context) => {
  const { manifest, outputDirectory } = await context.steps.run('build-script-assets', () => (
    context.subject.provision.build(channel, provisionContext(context))
  ));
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
      outputDirectory,
    },
  };
});
