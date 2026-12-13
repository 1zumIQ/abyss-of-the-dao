import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { redirect } from 'next/navigation';

import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// Proxy redirects admitted document requests before rendering; this redirect
// serves RSC navigations, which the client router follows.
export default function DraftIndexPage({ params }: { params: Promise<{ draftId: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { draftId } = yield* portStep(() => params);
    redirect(publicPageRoute(workshopDraftEditorPath(draftId, 'basic')));
  }));
}
