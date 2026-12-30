import { redirectInLocale } from '@daoyuan/i18n/redirect';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// Proxy redirects admitted document requests before rendering; this redirect
// serves RSC navigations, which the client router follows.
export default function DraftIndexPage({ params }: { params: Promise<{ draftId: string; locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { draftId, locale } = yield* portStep(() => params);
    redirectInLocale(locale, publicPageRoute(workshopDraftEditorPath(draftId, 'basic')));
  }));
}
