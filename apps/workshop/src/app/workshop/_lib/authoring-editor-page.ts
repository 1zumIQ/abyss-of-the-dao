import 'server-only';

import { cache } from 'react';

import { readAuthoringEditorPageBundle } from '@/modules/authoring/server/editor-query';
import type {
  WorkshopAuthoringEditorPageBundle,
  WorkshopAuthoringEditorPageRequest,
  WorkshopAuthoringEditorPageSection,
} from '@/modules/authoring/server/read-model';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';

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
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringEditorPageBundle(
        transaction,
        actor,
        draftId,
        page,
      ),
    );
    return outcome?.result ?? null;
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
