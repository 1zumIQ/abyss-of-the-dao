import { Buffer } from 'node:buffer';
import path from 'node:path';

import { TARGET_SITE_ORIGINS } from '@daoyuan/cli/target';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { creatorBuildContract } from './contract';

export default defineOperation(creatorBuildContract, async (input, context) => {
  const workshopOrigin = TARGET_SITE_ORIGINS[input.target];
  const outputDirectory = input.outDir === undefined
    ? context.artifacts.path('character-creator')
    : path.resolve(context.repositoryRoot, input.outDir);
  const result = await context.steps.run('build-character-creator', () => context.subject.provision.build({
    workshopOrigin,
    outputDirectory,
    includeDebug: !input.skipDebug,
  }, provisionContext(context)));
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
