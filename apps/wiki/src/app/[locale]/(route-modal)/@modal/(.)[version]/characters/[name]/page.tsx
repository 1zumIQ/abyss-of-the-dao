import { WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { WorkshopEntryModal } from '@/app/composition/workshop-entry-route';
import { ModalCharacterPage } from '@/features/modal/character/ModalCharacterPage';

/**
 * Intercepts character details of every source. `/vws/characters/<entry>` has
 * the shape of `/<version>/characters/<name>`, and vinext gives a static
 * intercepting segment no precedence over a dynamic one, so a separate
 * `(.)vws/characters` page would leave the match to manifest order.
 */
export default function InterceptedCharacterPage({ params }: { params: Promise<{ version: string; name: string }> }) {
  return runPromise(Effect.gen(function* () {
    const { version, name } = yield* portStep(() => params);
    return yield* portStep(() => `/${version}` === WORKSHOP_WIKI_PATH
      ? WorkshopEntryModal({ params: Promise.resolve({ entryId: name }), kind: 'character' })
      : ModalCharacterPage({ params }));
  }));
}
