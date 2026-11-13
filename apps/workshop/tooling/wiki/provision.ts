import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse as parseJsonc, type ParseError } from 'jsonc-parser';
import { z } from 'zod';

import { safeFailureCode } from '@daoyuan/cli/failure';
import { blocked, failed } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { produceBuiltinWikiDatasets } from '@daoyuan/data/wiki-datasets';
import type { WikiPublicationDestination, WikiPublicationProvision } from '@daoyuan/app-manifest/provisions';
import {
  WIKI_DATASET_RETENTION_MS,
  wikiPublicationWorkflowInputCodec,
  wikiSelectionFingerprint,
} from '@daoyuan/wiki-authoring/publication';
import {
  readWikiBuiltinSelections,
  selectWikiBuiltinDataset,
} from '@daoyuan/wiki-authoring/server/builtin-selection';
import { readWikiPublicationSelections } from '@daoyuan/wiki-authoring/server/publication-source';
import { withWorkshopDb } from '@/platform/database';

import { WORKSHOP_FAILURE_CODE, workshopDatabaseEnvironment } from '../database/provision';
import { assertWorkshopAdministratorTarget } from '../environment/workshop-command-environment';
import { workshopCloudflareCredentials } from '../storage/provision';
import { exportWikiBuiltinReferences } from './export-references';
import { publishWikiSdkWithWrangler } from './publish-wiki-sdk';

const bindingsSchema = z.looseObject({
  kv_namespaces: z.array(z.looseObject({ binding: z.string(), id: z.string().min(1).optional() })).optional(),
  workflows: z.array(z.looseObject({ binding: z.string(), name: z.string().min(1) })).optional(),
});
const wranglerSchema = z.looseObject({
  env: z.looseObject({ preview: bindingsSchema, production: bindingsSchema }),
});

/**
 * The target's Dataset namespace and publication Workflow, as
 * `apps/workshop/wrangler.jsonc` binds them for that environment.
 */
export async function readWikiPublicationDestination(
  workspaceRoot: string,
  target: Target,
): Promise<WikiPublicationDestination> {
  const errors: ParseError[] = [];
  let source: unknown;
  try {
    source = parseJsonc(await readFile(resolve(workspaceRoot, 'wrangler.jsonc'), 'utf8'), errors);
  } catch (error) {
    throw failed('apps/workshop/wrangler.jsonc is unreadable', { cause: error });
  }
  const parsed = wranglerSchema.safeParse(source);
  if (errors.length > 0 || !parsed.success) throw failed('apps/workshop/wrangler.jsonc is invalid');
  const bindings = parsed.data.env[target];
  const namespaceId = bindings.kv_namespaces?.find(({ binding }) => binding === 'WIKI_DATASETS')?.id;
  const workflowName = bindings.workflows?.find(({ binding }) => binding === 'WIKI_PUBLICATION_WORKFLOW')?.name;
  if (namespaceId === undefined || workflowName === undefined) {
    throw blocked(`Wiki Datasets are not configured for ${target}: apps/workshop/wrangler.jsonc env.${target} `
      + `binds no ${namespaceId === undefined ? 'WIKI_DATASETS namespace ID' : 'WIKI_PUBLICATION_WORKFLOW'}`);
  }
  return { namespaceId, workflowName };
}

type WikiDatabase = Readonly<{ environment: NodeJS.ProcessEnv }>;

function onDatabase<Result>(
  database: unknown,
  operation: (connection: WorkshopDatabase) => Promise<Result>,
): Promise<Result> {
  return withWorkshopDb(operation, (database as WikiDatabase).environment);
}

/** Builtin Wiki Dataset production and selection and the Wiki SDK, for the `wiki` commands and `storage wiki-sdk publish`. */
export const workshopWikiPublication = {
  retentionMs: WIKI_DATASET_RETENTION_MS,
  credentials: workshopCloudflareCredentials,
  destination: (target, context) => readWikiPublicationDestination(context.workspaceRoot, target),
  produce: () => produceBuiltinWikiDatasets(),
  async database(target, context) {
    const environment = await workshopDatabaseEnvironment(target, `wiki:publication:${target}`, context);
    try {
      // Selection writes; confirm the connection reaches this target's read-write database first.
      await assertWorkshopAdministratorTarget(target, environment);
    } catch (error) {
      throw failed(`Workshop ${target} database target check failed: ${
        safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_DATABASE_TARGET_CHECK_FAILED')}`);
    }
    return { environment } satisfies WikiDatabase;
  },
  readSelections: (database) => onDatabase(database, readWikiBuiltinSelections),
  select: (database, request) => onDatabase(database, (connection) => selectWikiBuiltinDataset(connection, request)),
  readSelectionFingerprint: async (database) => (
    wikiSelectionFingerprint(await onDatabase(database, readWikiPublicationSelections))
  ),
  workflowParams: (run) => wikiPublicationWorkflowInputCodec.encode(
    run.task === 'publish' ? { task: 'publish', origin: 'operator' } : run,
  ),
  // The tree is written from the same produced Datasets `wiki publish` uploads.
  exportReferences: async ({ sdkDirectory }) => (
    exportWikiBuiltinReferences(sdkDirectory, await produceBuiltinWikiDatasets())
  ),
  // Nothing reads a publication until an operator sets the Wiki Agent's `sdk_revision` to its commit.
  publishSdk: ({ target, commit, apply }, context) => (
    publishWikiSdkWithWrangler(target, commit, apply, { environment: context.environment, log: context.log })
  ),
} satisfies WikiPublicationProvision;
