import path from 'node:path';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { wikiExportReferencesContract } from './contract';

/** The checkout `tooling/agent-environment/third-party.sh` clones. */
const DEFAULT_SDK_CHECKOUT = 'third-party/daoyuan-wiki-sdk';

/**
 * Writes the builtin reference tree of this checkout into a Wiki SDK
 * checkout: the same Datasets `wiki publish` uploads, as one Markdown file
 * per entry. The result is reviewed and committed in the SDK repository;
 * updating the references a run reads is a new SDK commit, never a deployment.
 */
export default defineOperation(wikiExportReferencesContract, async (input, context) => {
  const sdkDirectory = path.resolve(context.repositoryRoot, input.out ?? DEFAULT_SDK_CHECKOUT);
  const exported = await context.steps.run('export-references', () => (
    context.subject.provision.exportReferences({ sdkDirectory }, provisionContext(context))
  ));
  return {
    status: 'passed',
    data: {
      directory: path.relative(context.repositoryRoot, exported.directory),
      files: exported.files,
      versions: exported.versions,
    },
  };
});
