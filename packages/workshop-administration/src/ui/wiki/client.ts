'use client';
import useSWR from 'swr';

import {
  requestWorkshopData,
  type WorkshopDataError,
} from '@daoyuan/workshop-client/data';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import {
  wikiBulkResponseSchema,
  wikiGenerationResponseCodec,
  wikiQueueResponseSchema,
  wikiRunResponseSchema,
  wikiRunsResponseSchema,
  type WikiBulkCommand,
  type WikiBulkResult,
  type WikiGenerationCommand,
  type WikiGenerationView,
  type WikiQueueQuery,
  type WikiQueueView,
  type WikiRunDetailView,
  type WikiRunsQuery,
  type WikiRunsView,
  wikiEntryEditorResponseSchema,
  wikiEntryRevisionMutationResponseSchema,
  wikiEntryRevisionResponseSchema,
  wikiPackageEntriesResponseSchema,
  type WikiEntryEditorView,
  type WikiEntryRevisionCommand,
  type WikiEntryRevisionContentView,
  type WikiPackageEntriesView,
} from '@daoyuan/workshop-administration/domain';

const API_ROOT = '/workshop/api/admin/wiki';

/** The resources the Wiki pages read; a command reloads the ones it changed. */
export const wikiAdministrationDataKeys = Object.freeze({
  packageEntries: (packageRecordId: string) => (
    ['workshop-data', 'administration', 'wiki-package-entries', packageRecordId] as const
  ),
  entry: (entryId: string) => (
    ['workshop-data', 'administration', 'wiki-entry', entryId] as const
  ),
  queue: (query: WikiQueueQuery) => (
    ['workshop-data', 'administration', 'wiki-queue', JSON.stringify(query)] as const
  ),
  runs: (query: WikiRunsQuery) => (
    ['workshop-data', 'administration', 'wiki-runs', JSON.stringify(query)] as const
  ),
  run: (runId: string) => (
    ['workshop-data', 'administration', 'wiki-run', runId] as const
  ),
});

/** Waits for one Workshop data envelope and returns its data. */
function envelopeData<Value>(
  request: Promise<{ readonly data: Value }>,
): Promise<Value> {
  return runPromise(Effect.map(awaitPort(request), (response) => response.data));
}

function withQuery(pathname: string, values: Readonly<Record<string, string | null | undefined>>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) search.set(key, value);
  const encoded = search.toString();
  return encoded === '' ? pathname : `${pathname}?${encoded}`;
}

function readWikiQueue(query: WikiQueueQuery): Promise<WikiQueueView> {
  return envelopeData(requestWorkshopData(
    withQuery(`${API_ROOT}/queue`, {
      queue: query.queue,
      q: query.search,
      work: query.packageRecordId,
      kind: query.kind === 'all' ? null : query.kind,
      model: query.model,
      cursorSortAt: query.cursor?.sortAt,
      cursorEntryId: query.cursor?.entryId,
    }),
    wikiQueueResponseSchema,
  ));
}

/**
 * A queue's page and counts. The previous page stays shown while the next one loads. A null query
 * reads nothing, for a page that needs the queue only once a dialog opens.
 */
export function useWikiQueue(query: WikiQueueQuery | null) {
  return useSWR<WikiQueueView, WorkshopDataError>(
    query === null ? null : wikiAdministrationDataKeys.queue(query),
    () => readWikiQueue(query!),
    { keepPreviousData: true },
  );
}

export function useWikiRuns(query: WikiRunsQuery) {
  return useSWR<WikiRunsView, WorkshopDataError>(
    wikiAdministrationDataKeys.runs(query),
    () => envelopeData(requestWorkshopData(
      withQuery(`${API_ROOT}/runs`, {
        q: query.search,
        status: query.status === 'all' ? null : query.status,
        by: query.startedBy === 'anyone' ? null : query.startedBy,
        cursorStartedAt: query.cursor?.startedAt,
        cursorRunId: query.cursor?.runId,
      }),
      wikiRunsResponseSchema,
    )),
    { keepPreviousData: true },
  );
}

/** One run's entry outcomes, read when the run is opened. */
export function useWikiRun(runId: string | null) {
  return useSWR<WikiRunDetailView, WorkshopDataError>(
    runId === null ? null : wikiAdministrationDataKeys.run(runId),
    () => envelopeData(requestWorkshopData(`${API_ROOT}/runs/${runId}`, wikiRunResponseSchema)),
    { refreshInterval: (detail) => detail?.run.status === 'running' ? 5_000 : 0 },
  );
}

export function sendWikiBulkAction(command: WikiBulkCommand['data']): Promise<WikiBulkResult> {
  return envelopeData(sendWorkshopMutation({
    report: { subsystem: 'administration', operation: 'wiki_queue_bulk' },
    pathname: `${API_ROOT}/queue/bulk`,
    body: { schemaVersion: 1, data: command } satisfies WikiBulkCommand,
    responseSchema: wikiBulkResponseSchema,
    operationLabel: 'Wiki bulk action',
  }));
}

/** Plans, and with `apply` starts, the generation runs of one work. */
export function requestWikiGeneration(command: WikiGenerationCommand['data'], operationId?: string): Promise<WikiGenerationView> {
  return envelopeData(sendWorkshopMutation({
    report: { subsystem: 'administration', operation: 'start_wiki_generation' },
    pathname: `${API_ROOT}/generation`,
    body: { schemaVersion: 1, data: command } satisfies WikiGenerationCommand,
    idempotencyKey: operationId,
    responseSchema: wikiGenerationResponseCodec.decodedSchema,
    operationLabel: 'Wiki generation',
  }));
}

export function retryWikiRun(runId: string, operationId: string): Promise<WikiGenerationView> {
  return envelopeData(sendWorkshopMutation({
    report: { subsystem: 'administration', operation: 'retry_wiki_generation' },
    pathname: `${API_ROOT}/runs/${runId}/retry`,
    body: {},
    idempotencyKey: operationId,
    responseSchema: wikiGenerationResponseCodec.decodedSchema,
    operationLabel: 'Wiki generation retry',
  }));
}

/** A work as its pages head it, with the character and Worldbook entries of its highest available release. */
export function useWikiPackageEntries(packageRecordId: string) {
  return useSWR<WikiPackageEntriesView, WorkshopDataError>(
    wikiAdministrationDataKeys.packageEntries(packageRecordId),
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/packages/${encodeURIComponent(packageRecordId)}/entries`,
      wikiPackageEntriesResponseSchema,
    )),
  );
}

export function useWikiEntryEditor(entryId: string) {
  return useSWR<WikiEntryEditorView, WorkshopDataError>(
    wikiAdministrationDataKeys.entry(entryId),
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/entries/${entryId}`,
      wikiEntryEditorResponseSchema,
    )),
  );
}

export function getWikiEntryRevision(
  entryId: string,
  revisionId: string,
): Promise<WikiEntryRevisionContentView> {
  return envelopeData(requestWorkshopData(
    `${API_ROOT}/entries/${entryId}/revisions/${revisionId}`,
    wikiEntryRevisionResponseSchema,
  ));
}

export function selectWikiEntryRevision(entryId: string, command: WikiEntryRevisionCommand['data']) {
  return envelopeData(sendWorkshopMutation({
    report: { subsystem: 'administration', operation: 'revise_wiki_entry' },
    pathname: `${API_ROOT}/entries/${entryId}/revisions`,
    body: { schemaVersion: 1, data: command } satisfies WikiEntryRevisionCommand,
    responseSchema: wikiEntryRevisionMutationResponseSchema,
    operationLabel: 'Wiki entry revision',
  }));
}
