import 'server-only';

import { redirectInLocale } from '@daoyuan/i18n/redirect';
import { unstable_rethrow } from 'next/navigation';
import { cache } from 'react';

import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';
import { readAuthoringEditorPages } from '@daoyuan/editor/authoring/server/editor-query';
import { workshopValidationCatalog } from '@/platform/validation/catalog';
import {
  workshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageBundle,
  type WorkshopAuthoringEditorPageRequest,
  type WorkshopAuthoringEditorPageSection,
} from '@daoyuan/editor/authoring/server/read-model';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { editorValidationUnavailableReporter } from './degraded-authoring-read';
import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

function reportEditorRead(request: Request, section: WorkshopAuthoringEditorPageSection) {
  return (error: unknown) => Effect.sync(() => {
    // A Next.js control signal (redirect, not found) leaves unreported.
    unstable_rethrow(error);
    reportWorkshopFailure(error, {
      boundary: 'next-request',
      subsystem: 'authoring',
      operation: `read_draft_editor_${section.replaceAll('-', '_')}`,
      routeType: 'render',
      method: request.method,
    }, request);
  });
}

/**
 * Layout and page render in parallel. Collect their projections while the actor is being
 * resolved. A retained layout contributes no request, and a late leaf gets its own snapshot.
 */
function editorRender(_draftId: string) {
  return { pages: [] as WorkshopAuthoringEditorPageRequest[], started: false };
}

const currentEditorRender = cache(editorRender);
const readEditorRender = cache((draftId: string, render: ReturnType<typeof editorRender>) => runPromise(Effect.gen(function* () {
  const identityRequest = yield* portStep(() => createPrivateWorkshopPageRequest());
  const request = new Request(new URL(`/workshop/drafts/${encodeURIComponent(draftId)}`, identityRequest.url), identityRequest);
  const outcome = yield* portStep(() => workshopPageRequestIdentity.withReadOnlyActor(
    identityRequest,
    (actor, transaction) => runFailurePhase('draft_read', () => {
      render.started = true;
      return readAuthoringEditorPages(transaction, actor, draftId, render.pages, {
        validationCatalog: workshopValidationCatalog,
        entryContent: packageRecordId => createEntryContentResolver({
          privateStore: createWorkshopBlobReadPlatform().privateStore, packageRecordId,
        }),
        reportValidationUnavailable: editorValidationUnavailableReporter(request, 'render'),
      });
    }),
  )).pipe(Effect.tapError(error => reportEditorRead(
    request, render.pages.find(page => page.section !== 'shell')?.section ?? 'shell',
  )(error)));
  return { request, pages: outcome?.result };
})));

const loadSelectedEditorPage = privateWorkshopPageLoader(
  cache((draftId: string, section: WorkshopAuthoringEditorPageSection, selection?: string) => runPromise(Effect.gen(function* () {
    const current = currentEditorRender(draftId);
    const render = current.started ? editorRender(draftId) : current;
    const index = render.pages.push(workshopAuthoringEditorPageRequest(section, selection)) - 1;
    const { request, pages } = yield* portStep(() => readEditorRender(draftId, render));
    const bundle = pages?.[index] ?? null;
    // Only the leaf resolves replacement content, after the shared transaction has closed.
    if (bundle?.section === 'entries' && typeof bundle.selectedEntry === 'function') {
      const selectedEntry = yield* portStep(bundle.selectedEntry).pipe(Effect.tapError(reportEditorRead(request, section)));
      return { ...bundle, selectedEntry };
    }
    if (bundle?.section === 'basic' && typeof bundle.entry === 'function') {
      const entry = yield* portStep(bundle.entry).pipe(Effect.tapError(reportEditorRead(request, section)));
      return { ...bundle, entry };
    }
    return bundle;
  }))),
);

/**
 * Loads one editor page and follows the bundle's redirect to the section the
 * draft's authoring mode shows instead. `redirectSearchParams` travel with that
 * redirect.
 */
export function loadEditorPageBundle<Section extends WorkshopAuthoringEditorPageSection>(
  { draftId, locale }: Readonly<{ draftId: string; locale: string }>,
  section: Section,
  selection?: string,
  redirectSearchParams?: Readonly<Record<string, string | string[] | undefined>>,
): Promise<WorkshopAuthoringEditorPageBundle<Section> | null> {
  return runPromise(Effect.gen(function* () {
    // Scalar cache arguments preserve request-local reuse.
    const bundle = yield* portStep(() => loadSelectedEditorPage(draftId, section, selection));
    if (bundle && bundle.section !== 'shell' && bundle.redirectSection) {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(redirectSearchParams ?? {})) {
        if (typeof value === 'string') search.set(key, value);
      }
      const query = search.size > 0 ? `?${search.toString()}` : '';
      redirectInLocale(locale, publicPageRoute(`${workshopDraftEditorPath(draftId, bundle.redirectSection)}${query}`));
    }
    // The query returns exactly the selected page; this keeps that relation after React.cache.
    return bundle as WorkshopAuthoringEditorPageBundle<Section> | null;
  }));
}
