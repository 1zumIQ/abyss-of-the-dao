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

export function useWikiPackageEntries(packageId: string) {
  return useSWR<WikiPackageEntriesView, WorkshopDataError>(
    ['workshop-data', 'administration', 'wiki-package-entries', packageId] as const,
    async () => (await requestWorkshopData(
      `${API_ROOT}/packages/${encodeURIComponent(packageId)}/entries`,
      wikiPackageEntriesResponseSchema,
    )).data,
  );
}

export function useWikiEntryEditor(entryId: string) {
  return useSWR<WikiEntryEditorView, WorkshopDataError>(
    ['workshop-data', 'administration', 'wiki-entry', entryId] as const,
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
