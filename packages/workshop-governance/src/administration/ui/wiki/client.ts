'use client';
import useSWR from 'swr';

import {
  requestWorkshopData,
  type WorkshopDataError,
} from '@daoyuan/workshop-client/data';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import {
  wikiEntryEditorResponseSchema,
  wikiEntryRevisionMutationResponseSchema,
  wikiEntryRevisionResponseSchema,
  wikiPackageEntriesResponseSchema,
  type WikiEntryEditorView,
  type WikiEntryRevisionCommand,
  type WikiEntryRevisionContentView,
  type WikiPackageEntriesView,
} from '@daoyuan/workshop-governance/administration/domain';

const API_ROOT = '/workshop/api/admin/wiki';

/** The resources the Wiki pages read; a command reloads the ones it changed. */
export const wikiAdministrationDataKeys = Object.freeze({
  packageEntries: (packageRecordId: string) => (
    ['workshop-data', 'administration', 'wiki-package-entries', packageRecordId] as const
  ),
  entry: (entryId: string) => (
    ['workshop-data', 'administration', 'wiki-entry', entryId] as const
  ),
});

/** A work as its pages head it, with the character and Worldbook entries of its highest available release. */
export function useWikiPackageEntries(packageRecordId: string) {
  return useSWR<WikiPackageEntriesView, WorkshopDataError>(
    wikiAdministrationDataKeys.packageEntries(packageRecordId),
    async () => (await requestWorkshopData(
      `${API_ROOT}/packages/${encodeURIComponent(packageRecordId)}/entries`,
      wikiPackageEntriesResponseSchema,
    )).data,
  );
}

export function useWikiEntryEditor(entryId: string) {
  return useSWR<WikiEntryEditorView, WorkshopDataError>(
    wikiAdministrationDataKeys.entry(entryId),
    async () => (await requestWorkshopData(
      `${API_ROOT}/entries/${entryId}`,
      wikiEntryEditorResponseSchema,
    )).data,
  );
}

export async function getWikiEntryRevision(
  entryId: string,
  revisionId: string,
): Promise<WikiEntryRevisionContentView> {
  return (await requestWorkshopData(
    `${API_ROOT}/entries/${entryId}/revisions/${revisionId}`,
    wikiEntryRevisionResponseSchema,
  )).data;
}

export async function selectWikiEntryRevision(entryId: string, command: WikiEntryRevisionCommand['data']) {
  return (await sendWorkshopMutation({
    pathname: `${API_ROOT}/entries/${entryId}/revisions`,
    body: { schemaVersion: 1, data: command } satisfies WikiEntryRevisionCommand,
    responseSchema: wikiEntryRevisionMutationResponseSchema,
    operationLabel: 'Wiki entry revision',
  })).data;
}
