import 'server-only';

import { workshopAuthoringEntrySourceCodec } from '@daoyuan/editor/authoring/domain/editor-read-model';
import {
  materializeAuthoringEntrySource,
  readAuthoringEntryResourceReference,
} from '@daoyuan/editor/authoring/server/section-read-query';
import type { WorkshopDraftSectionRead } from '@daoyuan/editor/authoring/server/section-reads';
import { workshopDraftEntryLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { readWorkshopRouteParameters } from '../../_lib/http';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringEnvelopeResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
  type DynamicParameters,
} from './read-http';

/** Serves one Draft section read under the read-only actor. */
export async function readWorkshopDraftSection<Locator, Result>(
  request: Request,
  params: Promise<DynamicParameters>,
  section: WorkshopDraftSectionRead<Locator, Result>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, section.parametersSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => section.read(transaction, actor, parameters),
      process.env,
    );
    const result = outcome?.result;
    if (!result) return workshopAuthoringHttpError('NOT_FOUND', 404);
    return 'codec' in section
      ? workshopAuthoringEnvelopeResponse(section.codec, result)
      : workshopAuthoringDataResponse(section.dataSchema, result);
  } catch (error) {
    return reportAuthoringReadError(error, section.operation, request);
  }
}

/**
 * Readonly source of one Regex/script entry. The reference is read in the
 * read-only transaction; its resource is fetched and verified after it.
 */
export async function readWorkshopDraftEntrySource(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, workshopDraftEntryLocatorSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringEntryResourceReference(transaction, actor, parameters),
      process.env,
    );
    const reference = outcome?.result;
    if (!reference) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const source = await materializeAuthoringEntrySource(reference, createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId: reference.packageRecordId,
    }));
    return workshopAuthoringEnvelopeResponse(workshopAuthoringEntrySourceCodec, source);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_entry_source', request);
  }
}
