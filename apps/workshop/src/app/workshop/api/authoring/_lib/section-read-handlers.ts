import 'server-only';

import { WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION } from '@daoyuan/editor/authoring/domain';
import {
  materializeAuthoringEntrySource,
  readAuthoringEntryResourceReference,
} from '@daoyuan/editor/authoring/server/section-read-query';
import type { WorkshopDraftSectionRead } from '@daoyuan/editor/authoring/server/section-reads';
import { workshopDraftEntryLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { readWorkshopRouteParameters } from '../../_lib/http';

import { workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  respondAuthoringRead,
  workshopAuthoringReadResponse,
  type DynamicParameters,
} from './read-http';

/** Opens the uploaded resources of one package's Draft entries. */
export function resolveDraftEntry(packageRecordId: string) {
  return createEntryContentResolver({ privateStore: createWorkshopBlobReadPlatform().privateStore, packageRecordId });
}

/** Serves one Draft section read under the read-only actor. */
export function readWorkshopDraftSection<Locator, Result extends Readonly<Record<string, unknown>>>(
  request: Request,
  params: Promise<DynamicParameters>,
  section: WorkshopDraftSectionRead<Locator, Result>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, process.env);
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, section.parametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND');
    return yield* portStep(() => respondAuthoringRead(section.operation, request, () => runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => section.read(transaction, actor, parameters, resolveDraftEntry),
        process.env,
      ));
      const opened = outcome?.result;
      const result = typeof opened === 'function' ? yield* portStep(opened) : opened;
      if (!result) return workshopAuthoringHttpError('NOT_FOUND');
      return workshopAuthoringReadResponse(section.section, result, section.schemaVersion);
    }))));
  }));
}

/**
 * Readonly source of one Regex/script entry. The reference is read in the
 * read-only transaction; its resource is fetched and verified after it.
 */
export function readWorkshopDraftEntrySource(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, process.env);
    if (rejected) return rejected;
    const parameters = yield* readWorkshopRouteParameters(params, workshopDraftEntryLocatorSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND');
    return yield* portStep(() => respondAuthoringRead('get_entry_source', request, () => runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringEntryResourceReference(transaction, actor, parameters),
        process.env,
      ));
      const reference = outcome?.result;
      if (!reference) return workshopAuthoringHttpError('NOT_FOUND');
      const source = yield* portStep(() => materializeAuthoringEntrySource(reference, resolveDraftEntry(reference.packageRecordId)));
      return workshopAuthoringReadResponse('entry source', source, WORKSHOP_AUTHORING_ENTRY_SOURCE_SCHEMA_VERSION);
    }))));
  }));
}
