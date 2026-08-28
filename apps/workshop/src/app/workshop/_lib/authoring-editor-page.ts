import 'server-only';

import { cache } from 'react';

import { readAuthoringEditorPageBundle } from '@/modules/authoring/server/editor-query';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest } from './private-page-request';

export const loadEditorPageBundle = privateWorkshopPageLoader(
  cache(async (draftId: string) => {
    const request = await createPrivateWorkshopPageRequest(
      `/workshop/drafts/${encodeURIComponent(draftId)}`,
    );
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringEditorPageBundle(
        transaction,
        actor,
        draftId,
      ),
    );
    return outcome?.result ?? null;
  }),
);
