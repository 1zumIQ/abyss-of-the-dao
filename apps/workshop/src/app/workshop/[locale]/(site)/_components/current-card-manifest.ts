import { registeredCardByName } from '@daoyuan/content/versioning/cards';
import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import * as Effect from 'effect/Effect';

/**
 * The manifest a reset restores the current card to, from the signed Registry. Only a Tavern embed's
 * reset needs it, so the Registry session loads and connects for this one read.
 */
export function readCurrentCardManifest(cardName: string): Promise<PublishedCardManifest | undefined> {
  return runPromise(Effect.gen(function* () {
    const version = registeredCardByName(cardName)?.coreVersion;
    // Another author's card has no manifest to restore; the reset says so.
    if (version === undefined) return undefined;
    const { createBrowserWorkshopConsumerRegistrySession } = yield* importClientModule(
      'registry_session',
      () => import('@daoyuan/registry/client/consumer-session'),
    );
    const session = createBrowserWorkshopConsumerRegistrySession();
    const manifest = yield* Effect.acquireUseRelease(
      Effect.sync(() => session.connect()),
      () => portStep(() => session.cardManifest(version)),
      (disconnect) => Effect.sync(disconnect),
    );
    if (manifest === null) return yield* Effect.fail(new Error('Current CardManifest is absent from the Registry Index'));
    return manifest;
  }));
}
