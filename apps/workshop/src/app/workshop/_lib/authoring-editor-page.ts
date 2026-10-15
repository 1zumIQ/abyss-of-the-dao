import 'server-only';

import { unstable_rethrow } from 'next/navigation';
import { cache } from 'react';

import { readAuthoringEditorPageBundle } from '@/modules/authoring/server/editor-query';
import {
  projectWorkshopAuthoringReadModelError,
  type WorkshopAuthoringEditorPageBundle,
  type WorkshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageSection,
} from '@/modules/authoring/server/read-model';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';
import { runWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest } from './private-page-request';

const loadSelectedEditorPage = privateWorkshopPageLoader(
  cache(async (draftId: string, section: WorkshopAuthoringEditorPageSection, selection?: string) => {
    const request = await createPrivateWorkshopPageRequest(
      `/workshop/drafts/${encodeURIComponent(draftId)}`,
    );
    const page: WorkshopAuthoringEditorPageRequest = section === 'entries'
      ? { section, entryId: selection }
      : section === 'assets'
        ? { section, path: selection }
        : { section };
    try {
      const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => runWorkshopFailurePhase('draft_read', () => (
          readAuthoringEditorPageBundle(transaction, actor, draftId, page)
        )),
      );
      return outcome?.result ?? null;
    } catch (error) {
      unstable_rethrow(error);
      reportWorkshopFailure(error, {
        boundary: 'next-request',
        subsystem: 'authoring',
        operation: 'read_draft_editor_page',
        routeType: 'render',
        method: request.method,
        errorProjection: projectWorkshopAuthoringReadModelError(error),
      }, request);
      throw error;
    }
  }),
);

export function loadEditorPageBundle<Section extends WorkshopAuthoringEditorPageSection>(
  draftId: string,
  section: Section,
  selection?: string,
): Promise<WorkshopAuthoringEditorPageBundle<Section> | null> {
  // Scalar cache arguments preserve request-local reuse. The query returns
  // exactly the selected page; this keeps that relation after React.cache.
  return loadSelectedEditorPage(draftId, section, selection) as Promise<
    WorkshopAuthoringEditorPageBundle<Section> | null
  >;
}
