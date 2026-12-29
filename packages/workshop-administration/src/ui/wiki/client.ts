'use client';
import useSWR from 'swr';
import useSWRImmutable from 'swr/immutable';
import { wikiQueueParameters, wikiRunsParameters, withSearch } from '@daoyuan/workshop-administration/routes';

import {
  requestWorkshopData,
  type WorkshopDataError,
  type WorkshopRequestReport,
} from '@daoyuan/workshop-client/data';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import {
  wikiBulkResponseSchema,
  wikiGenerationResponseCodec,
  wikiQueueResponseSchema,
  wikiQueueWorksResponseSchema,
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

import { envelopeData } from '../data/client';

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

function readWikiQueue(query: WikiQueueQuery): Promise<WikiQueueView> {
  return envelopeData(requestWorkshopData(
    withSearch(`${API_ROOT}/queue`, wikiQueueParameters(query)),
    wikiQueueResponseSchema,
    { subsystem: 'administration', operation: 'list_wiki_queue' },
  ));
}

/** A queue's page and counts. The previous page stays shown while the next one loads. */
export function useWikiQueue(query: WikiQueueQuery) {
  return useSWR<WikiQueueView, WorkshopDataError>(
    wikiAdministrationDataKeys.queue(query),
    () => readWikiQueue(query),
    { keepPreviousData: true },
  );
}

export function useWikiQueueWorks(open: boolean) {
  return useSWR<Pick<WikiQueueView, 'works'>, WorkshopDataError>(
    open ? ['workshop-data', 'administration', 'wiki-queue-works'] : null,
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/queue?view=works`,
      wikiQueueWorksResponseSchema,
      { subsystem: 'administration', operation: 'list_wiki_queue' },
    )),
  );
}

export function useWikiRuns(query: WikiRunsQuery) {
  return useSWR<WikiRunsView, WorkshopDataError>(
    wikiAdministrationDataKeys.runs(query),
    () => envelopeData(requestWorkshopData(
      withSearch(`${API_ROOT}/runs`, wikiRunsParameters(query)),
      wikiRunsResponseSchema,
      { subsystem: 'administration', operation: 'list_wiki_generation_runs' },
    )),
    { keepPreviousData: true },
  );
}

/** One run's entry outcomes, read when the run is opened. */
export function useWikiRun(runId: string | null) {
  return useSWR<WikiRunDetailView, WorkshopDataError>(
    runId === null ? null : wikiAdministrationDataKeys.run(runId),
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/runs/${runId}`,
      wikiRunResponseSchema,
      { subsystem: 'administration', operation: 'get_wiki_generation_run' },
    )),
    { refreshInterval: (detail) => detail?.run.status === 'running' ? 5_000 : 0 },
  );
}

export const WIKI_BULK_ACTION_REPORT: WorkshopRequestReport = { subsystem: 'administration', operation: 'apply_wiki_bulk_action' };

export function sendWikiBulkAction(command: WikiBulkCommand['data']): Promise<WikiBulkResult> {
  return envelopeData(sendWorkshopMutation({
    report: WIKI_BULK_ACTION_REPORT,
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

export const WIKI_RUN_RETRY_REPORT: WorkshopRequestReport = { subsystem: 'administration', operation: 'retry_wiki_generation_run' };

export function retryWikiRun(runId: string, operationId: string): Promise<WikiGenerationView> {
  return envelopeData(sendWorkshopMutation({
    report: WIKI_RUN_RETRY_REPORT,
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
      { subsystem: 'administration', operation: 'list_wiki_package_entries' },
    )),
  );
}

export function useWikiEntryEditor(entryId: string) {
  return useSWR<WikiEntryEditorView, WorkshopDataError>(
    wikiAdministrationDataKeys.entry(entryId),
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/entries/${entryId}`,
      wikiEntryEditorResponseSchema,
      { subsystem: 'administration', operation: 'get_wiki_entry' },
    )),
  );
}

/** A revision's content never changes. The editor already has the current head. */
export function useWikiEntryRevision(entryId: string, revisionId: string | null) {
  return useSWRImmutable<WikiEntryRevisionContentView, WorkshopDataError>(
    revisionId === null ? null : ['workshop-data', 'administration', 'wiki-entry-revision', entryId, revisionId],
    () => envelopeData(requestWorkshopData(
      `${API_ROOT}/entries/${entryId}/revisions/${revisionId}`,
      wikiEntryRevisionResponseSchema,
      { subsystem: 'administration', operation: 'get_wiki_entry_revision' },
    )),
    { shouldRetryOnError: false },
  );
}

export const WIKI_ENTRY_REVISION_REPORT: WorkshopRequestReport = { subsystem: 'administration', operation: 'select_wiki_entry_revision' };

export function selectWikiEntryRevision(entryId: string, command: WikiEntryRevisionCommand['data']) {
  return envelopeData(sendWorkshopMutation({
    report: WIKI_ENTRY_REVISION_REPORT,
    pathname: `${API_ROOT}/entries/${entryId}/revisions`,
    body: { schemaVersion: 1, data: command } satisfies WikiEntryRevisionCommand,
    responseSchema: wikiEntryRevisionMutationResponseSchema,
    operationLabel: 'Wiki entry revision',
  }));
}
