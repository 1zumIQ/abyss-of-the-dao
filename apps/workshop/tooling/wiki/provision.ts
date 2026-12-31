import * as z from 'zod';

import { blocked, failed } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';
import { produceBuiltinWikiDatasets, publishesSameBuiltinContent } from '@daoyuan/data/wiki-datasets';
import type { ProvisionContext, WikiPublicationDestination, WikiPublicationProvision } from '@daoyuan/app-manifest/provisions';
import {
  WIKI_DATASET_RETENTION_MS,
  wikiPublicationWorkflowInputCodec,
} from '@daoyuan/wiki-authoring/publication';
import {
  readWikiBuiltinSelections,
  selectWikiBuiltinDataset,
} from '@daoyuan/wiki-authoring/server/builtin-selection';
import { readWikiPublicationFingerprint } from '@daoyuan/wiki-authoring/server/publication-source';
import { readWranglerSource } from '@daoyuan/workers-builds/wrangler-source';
import { withWorkshopDb } from '@/platform/database';

import { workshopWritableDatabaseEnvironment } from '../database/provision';
import { publishAgentSdkWithWrangler } from '../agent-sdk/wrangler-publication';
import { workshopCloudflareCredentials } from '../storage/provision';
import { exportWikiBuiltinReferences } from './export-references';
import { wikiSdkSource } from './publish-wiki-sdk';

const bindingsSchema = z.looseObject({
  kv_namespaces: z.array(z.looseObject({ binding: z.string(), id: z.string().min(1).optional() })).optional(),
  workflows: z.array(z.looseObject({ binding: z.string(), name: z.string().min(1) })).optional(),
});
const wranglerSchema = z.looseObject({
  env: z.looseObject({ preview: bindingsSchema, production: bindingsSchema }),
});

/**
 * The target's Dataset namespace and publication Workflow,
 * as `apps/workshop/wrangler.jsonc` names and binds them for that environment.
 */
export async function readWikiPublicationDestination(
  workspaceRoot: string,
  target: Target,
): Promise<WikiPublicationDestination> {
  let bindings: z.output<typeof bindingsSchema>;
  try {
    bindings = wranglerSchema.parse(readWranglerSource(workspaceRoot)).env[target];
  } catch (error) {
    throw failed('apps/workshop/wrangler.jsonc is unreadable or invalid', { cause: error });
  }
  const namespaceId = bindings.kv_namespaces?.find(({ binding }) => binding === 'WIKI_DATASETS')?.id;
  const workflowName = bindings.workflows?.find(({ binding }) => binding === 'WIKI_PUBLICATION_WORKFLOW')?.name;
  if (namespaceId === undefined || workflowName === undefined) {
    throw blocked(`Wiki Datasets are not configured for ${target}: apps/workshop/wrangler.jsonc env.${target} `
      + `binds no ${namespaceId === undefined ? 'WIKI_DATASETS namespace ID' : 'WIKI_PUBLICATION_WORKFLOW'}`);
  }
  return { namespaceId, workflowName };
}

/** Builtin Wiki Dataset production and selection and the Wiki SDK, for the `wiki` commands and `storage wiki-sdk publish`. */
export const workshopWikiPublication = {
  retentionMs: WIKI_DATASET_RETENTION_MS,
  credentials: workshopCloudflareCredentials,
  destination: (target, context) => readWikiPublicationDestination(context.workspaceRoot, target),
  produce: () => produceBuiltinWikiDatasets(),
  publishesProduced: (request) => publishesSameBuiltinContent(request),
  database: workshopWritableDatabaseEnvironment,
  readSelections: (environment) => withWorkshopDb(readWikiBuiltinSelections, environment),
  select: (environment, request) => withWorkshopDb((connection) => selectWikiBuiltinDataset(connection, request), environment),
  readSelectionFingerprint: (environment) => withWorkshopDb(readWikiPublicationFingerprint, environment),
  workflowParams: (run) => wikiPublicationWorkflowInputCodec.encode(
    run.task === 'publish' ? { task: 'publish', origin: 'operator' } : run,
  ),
  // The tree is written from the same produced Datasets `wiki publish` uploads.
  exportReferences: async ({ sdkDirectory }) => (
    exportWikiBuiltinReferences(sdkDirectory, await produceBuiltinWikiDatasets())
  ),
  // Nothing reads a publication until an operator sets the Wiki Agent's `sdk_revision` to its commit.
  publishSdk: async ({ target, commit, apply }, context) => publishAgentSdkWithWrangler(wikiSdkSource, { target, commit, apply }, {
    credentials: await workshopCloudflareCredentials(target, context),
    environment: context.environment,
    log: context.log,
  }),
} satisfies WikiPublicationProvision<ProvisionContext['environment']>;
