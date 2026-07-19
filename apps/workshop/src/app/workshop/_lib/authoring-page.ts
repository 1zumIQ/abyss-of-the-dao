import 'server-only';

import { headers } from 'next/headers';
import { cache } from 'react';
import { z } from 'zod';

import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
  workshopDraftResolutionPreviewSchemaV1,
} from '@/modules/authoring/domain';
import {
  WorkshopAuthoringDraftDiffError,
  WorkshopDraftResolutionPreviewError,
  workshopAuthoringDraftDiffRequestService,
  workshopAuthoringReadModelRequestService,
  workshopDraftResolutionPreviewRequestService,
} from '@/modules/authoring/server';
import { hasWorkshopPrimarySession } from '@/modules/identity/server';
import {
  assertWorkshopBrowserJsonSize,
  parseWorkshopBrowserJsonForRsc,
} from '@/platform/browser-json';

import { privateWorkshopPageLoader } from './private-page-loader';
import { projectWorkshopAuthoringDraftDiffForRsc } from './authoring-diff-page-data';

async function pageRequest(pathname: string): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  incoming.forEach((value, name) => requestHeaders.set(name, value));
  return new Request(`http://workshop.internal${pathname}`, {
    method: 'GET',
    headers: requestHeaders,
    cache: 'no-store',
  });
}

async function readOptional<Value>(
  read: Promise<unknown>,
  schema: z.ZodType<Value>,
): Promise<Value | null> {
  const value = await read;
  return value === null ? null : parseWorkshopBrowserJsonForRsc(schema, value);
}

export function assertAuthoringBrowserProps<Value>(value: Value): Value {
  return assertWorkshopBrowserJsonSize(value);
}

export const loadAuthoringDashboard = privateWorkshopPageLoader(cache(async () => (
  readOptional(
    workshopAuthoringReadModelRequestService.getDashboard(
      await pageRequest('/workshop/dashboard'),
    ),
    workshopAuthoringDashboardSchemaV1,
  )
)));

export const loadAuthoringSessionPresence = privateWorkshopPageLoader(cache(async () => (
  hasWorkshopPrimarySession(await pageRequest('/workshop/dashboard'))
)));

export const loadEditorShell = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getEditorShell(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}`),
      draftId,
    ),
    workshopAuthoringEditorReadModelSchemaV1,
  )
)));

export const loadEditorBasic = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getEditorBasic(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/basic`),
      draftId,
    ),
    workshopAuthoringEditorBasicSchemaV1,
  )
)));

export const loadEditorRelations = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getEditorRelations(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/relations`),
      draftId,
    ),
    workshopAuthoringEditorRelationsSchemaV1,
  )
)));

export const loadDraftResolutionPreview = privateWorkshopPageLoader(cache(async (draftId: string) => {
  try {
    return await readOptional(
      workshopDraftResolutionPreviewRequestService.getResolutionPreview(
        await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/relations`),
        draftId,
      ),
      workshopDraftResolutionPreviewSchemaV1,
    );
  } catch (error) {
    if (error instanceof WorkshopDraftResolutionPreviewError) return null;
    throw error;
  }
}));

export const loadEntryList = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getEntryList(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/entries`),
      draftId,
    ),
    workshopAuthoringEntryListSchemaV1,
  )
)));

export const loadEntry = privateWorkshopPageLoader(cache(async (draftId: string, entryId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getEntry(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/entries/${encodeURIComponent(entryId)}`),
      { draftId, entryId },
    ),
    workshopAuthoringEntryReadModelSchemaV1,
  )
)));

export const loadEditorReadme = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getReadme(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/readme`),
      draftId,
    ),
    workshopAuthoringReadmeReadModelSchemaV1,
  )
)));

export const loadStyleList = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getStyleList(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/assets`),
      draftId,
    ),
    workshopAuthoringStyleListSchemaV1,
  )
)));

export const loadStyle = privateWorkshopPageLoader(cache(async (draftId: string, path: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getStyle(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/assets`),
      { draftId, path },
    ),
    workshopAuthoringStyleReadModelSchemaV1,
  )
)));

export const loadEditorAssets = privateWorkshopPageLoader(cache(async (draftId: string) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getAssets(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/assets`),
      draftId,
    ),
    workshopAuthoringAssetsReadModelSchemaV1,
  )
)));

export const loadValidationFindings = privateWorkshopPageLoader(cache(async (draftId: string, offset: number = 0) => (
  readOptional(
    workshopAuthoringReadModelRequestService.getValidationFindings(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/release`),
      { draftId, offset },
    ),
    workshopAuthoringValidationFindingsPageSchemaV1,
  )
)));

export const loadDraftDiff = privateWorkshopPageLoader(cache(async (draftId: string) => {
  try {
    const result = await workshopAuthoringDraftDiffRequestService.getDraftDiff(
      await pageRequest(`/workshop/drafts/${encodeURIComponent(draftId)}/release`),
      draftId,
    );
    return result === null
      ? null
      : projectWorkshopAuthoringDraftDiffForRsc(result);
  } catch (error) {
    if (
      error instanceof WorkshopAuthoringDraftDiffError
      && error.code === 'DRAFT_DIFF_CURRENT_INVALID'
    ) {
      return null;
    }
    throw error;
  }
}));
