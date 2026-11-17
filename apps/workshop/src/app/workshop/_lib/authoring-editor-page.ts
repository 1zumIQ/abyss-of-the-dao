import 'server-only';

import { redirect, unstable_rethrow } from 'next/navigation';
import { cache } from 'react';

import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';
import { readAuthoringEditorPageBundle } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import {
  projectWorkshopAuthoringReadModelError,
  workshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageBundle,
  type WorkshopAuthoringEditorPageSection,
} from '@daoyuan/editor/authoring/server/read-model';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

const loadSelectedEditorPage = privateWorkshopPageLoader(
  cache(async (draftId: string, section: WorkshopAuthoringEditorPageSection, selection?: string) => {
    const request = await createPrivateWorkshopPageRequest(
      `/workshop/drafts/${encodeURIComponent(draftId)}`,
    );
    const page = workshopAuthoringEditorPageRequest(section, selection);
    try {
      const outcome = await workshopPageRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => runFailurePhase('draft_read', () => (
          readAuthoringEditorPageBundle(transaction, actor, draftId, page, {
            validationCatalog: workshopValidationCatalog,
          })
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

/**
 * Loads one editor page and follows the bundle's redirect to the section the
 * draft's authoring mode shows instead. `redirectSearchParams` travel with that
 * redirect.
 */
export async function loadEditorPageBundle<Section extends WorkshopAuthoringEditorPageSection>(
  draftId: string,
  section: Section,
  selection?: string,
  redirectSearchParams?: Readonly<Record<string, string | string[] | undefined>>,
): Promise<WorkshopAuthoringEditorPageBundle<Section> | null> {
  // Scalar cache arguments preserve request-local reuse.
  const bundle = await loadSelectedEditorPage(draftId, section, selection);
  if (bundle && bundle.section !== 'shell' && bundle.redirectSection) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(redirectSearchParams ?? {})) {
      if (typeof value === 'string') search.set(key, value);
    }
    const query = search.size > 0 ? `?${search.toString()}` : '';
    redirect(publicPageRoute(`${workshopDraftEditorPath(draftId, bundle.redirectSection)}${query}`));
  }
  // The query returns exactly the selected page; this keeps that relation after React.cache.
  return bundle as WorkshopAuthoringEditorPageBundle<Section> | null;
}
