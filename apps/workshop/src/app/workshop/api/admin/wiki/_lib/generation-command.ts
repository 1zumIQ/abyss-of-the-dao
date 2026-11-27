import 'server-only';

import {
  withWikiGenerationLaneFailures,
  type WikiGenerationRequest,
  type WikiGenerationStart,
} from '@daoyuan/wiki-authoring/agent/generation';
import type {
  RunWikiGenerationOperation,
  WikiGenerationOperation,
  WikiGenerationOperationPlan,
} from '@daoyuan/wiki-authoring/server/generation-operation';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
  WIKI_RUN_NOT_RETRYABLE_CODE,
  wikiAuthoringUuidSchema,
  wikiGenerationResponseCodec,
} from '@daoyuan/workshop-administration/domain';

import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import { workshopPublisherAdminHttpError } from '../../_lib/http';

export type GenerationCommands = Readonly<{
  startGeneration(request: WikiGenerationRequest): Promise<WikiGenerationStart>;
  runGenerationOperation: RunWikiGenerationOperation;
}>;

const operationId = wikiAuthoringUuidSchema.nullable();

/** Plans and legacy requests run directly. Keyed actions admit the entire plan once. */
export async function executeGenerationCommand<Result>(
  commands: GenerationCommands,
  operation: WikiGenerationOperation | null,
  read: (stored: unknown, failedWorkflows: ReadonlySet<string>) => Result,
  prepare: () => Promise<WikiGenerationOperationPlan<Result>>,
): Promise<Result> {
  if (operation !== null) return commands.runGenerationOperation(operation, read, prepare);
  const { requests, result } = await prepare();
  const starts: WikiGenerationStart[] = [];
  for (const request of requests) starts.push(await commands.startGeneration(request));
  return result(starts);
}

/** A manual start or retry, including one whose response the client lost. */
export async function wikiGenerationCommandResponse(
  request: Request,
  commands: GenerationCommands,
  operation: Omit<WikiGenerationOperation, 'id'> | null,
  resolveRequest: () => Promise<WikiGenerationRequest | 'not_found' | 'not_retryable'>,
): Promise<Response> {
  const key = operationId.safeParse(request.headers.get('Idempotency-Key')?.toLowerCase() ?? null);
  if (!key.success) return workshopPublisherAdminHttpError('INVALID_REQUEST');

  type Result = ReturnType<typeof wikiGenerationResponseCodec.encode> | 'not_found' | 'not_retryable';
  const response = await executeGenerationCommand<Result>(
    commands,
    operation !== null && key.data !== null ? { ...operation, id: key.data } : null,
    (stored, failedWorkflows) => {
      if (stored === 'not_found' || stored === 'not_retryable') return stored;
      const { data } = wikiGenerationResponseCodec.decode(stored);
      return wikiGenerationResponseCodec.encode(data.status === 'ready'
        ? withWikiGenerationLaneFailures(data, failedWorkflows)
        : data);
    },
    async () => {
      const input = await resolveRequest();
      if (typeof input === 'string') return { requests: [], result: () => input };
      return {
        requests: [input],
        result: (starts) => {
          const start = starts[0]!;
          return start.status === 'not_found' ? 'not_found' : wikiGenerationResponseCodec.encode(start);
        },
      };
    },
  );
  if (response === 'not_found') return workshopPublisherAdminHttpError('NOT_FOUND');
  if (response === 'not_retryable') {
    return workshopValidatedBrowserJsonResponse({
      schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
      data: { code: WIKI_RUN_NOT_RETRYABLE_CODE, message: 'The Wiki generation run has nothing to retry' },
    }, { status: 409, headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
  }
  return workshopValidatedBrowserJsonResponse(response, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
}
