import { Buffer } from 'node:buffer';
import path from 'node:path';

import { defineOperation } from '@daoyuan/cli/operation';
import { TARGET_SITE_ORIGINS } from '@daoyuan/cli/target';
import { creatorBuildContract } from '@daoyuan/ops-cli/contracts/creator';

import { buildCharacterCreator } from '../../build/build-character-creator';

export default defineOperation(creatorBuildContract, async (input, context) => {
  const workshopOrigin = TARGET_SITE_ORIGINS[input.target];
  const outputDirectory = input.outDir === undefined
    ? context.artifacts.path('character-creator')
    : path.resolve(context.repositoryRoot, input.outDir);
  const result = await context.steps.run('build-character-creator', () => buildCharacterCreator({
    workshopOrigin,
    outputDirectory,
    includeDebug: !input.skipDebug,
    environment: context.environment,
  }));
  const relative = (file: string | null) => (file === null ? null : path.relative(context.repositoryRoot, file));
  return {
    status: 'passed',
    artifactPath: relative(result.regexPath)!,
    data: {
      target: input.target,
      workshopOrigin,
      buildId: result.buildId,
      regexId: result.regex.id,
      outputDirectory: relative(result.outputDirectory),
      regex: relative(result.regexPath),
      debugHtml: relative(result.debugHtmlPath),
      authoringNotes: relative(result.guidancePath),
      bytes: Buffer.byteLength(result.regex.replaceString),
    },
  };
});
