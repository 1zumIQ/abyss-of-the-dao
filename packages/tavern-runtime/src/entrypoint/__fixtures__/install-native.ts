import { decodeWorkshopTavernSnapshotBytes, type WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { nativeInstallClient } from './install-client';
import { capturedCreatorOriginals, creatorMatches, type InstallVariant } from './install-input';
import { workshopTavernWorldbookName } from '../../domain';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createPublishedWorkshopTavernCoreCardSource } from '../../runtime/core-card-source';
import { runPromise } from '@daoyuan/effect-kit/run';
import type * as Effect from 'effect/Effect';

/**
 * `originalCreator` is the unpatched built-in creator an earlier harness
 * captured before installing; a harness created after a reload needs it to
 * restore the original.
 */
export function createInstallHarness(
  sourceWindow: () => Window, fixture: InstallVariant, version: string, workerSource: string, originalCreator: WorkshopTavernObservedRegexV1 | null,
) {
  let pristineCreator = originalCreator;
  const { adapter, capture, apply, events } = nativeInstallClient(sourceWindow, fixture, workerSource, {
    coreCardSource: createPublishedWorkshopTavernCoreCardSource({ originals: capturedCreatorOriginals(fixture.target, () => pristineCreator) }),
  });
  let staleRegexCapture: Effect.Success<ReturnType<typeof adapter.captureCharacterRegexes>> | null = null;
  return {
    async apply(installed: boolean) {
      const captured = await capture();
      const { snapshot } = captured;
      if (installed) {
        staleRegexCapture = await runPromise(adapter.captureCharacterRegexes());
        pristineCreator = snapshot.regexes.find(item => creatorMatches(fixture.bindings[version]!, item.regex))?.regex ?? null;
      }
      if (!pristineCreator) throw new Error('Original creator missing from the registered card');
      const creator = fixture.packages.find(pkg => pkg.kind === 'creator')!;
      const { plan, proposed, terminal: result } = await apply(captured, { original: pristineCreator, target: fixture.target },
        session => installed
          ? session.setPackageIntents(fixture.packages.map(({ packageId }) => ({ packageId, intent: { operation: 'add-unlocked' } })))
          : session.setPackageIntent(creator.packageId, { operation: 'remove' }));
      if (result.type !== 'result') throw new Error(`Native apply failed: ${JSON.stringify(result)}`);
      const finalSnapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
      return { plan, proposed, sourceSnapshotId: result.sourceSnapshotId, snapshot: finalSnapshot, originalCreator: pristineCreator, managedWorldbookName: finalSnapshot.installation ? workshopTavernWorldbookName(finalSnapshot.installation.installationId) : null, events };
    },
    async staleCasProbe() {
      if (!staleRegexCapture) throw new Error('Capture before installation is required');
      try {
        // Character editing can remount native helper scripts after apply.
        const currentBridge = createWorkshopTavernOwnerBridge(sourceWindow());
        const mutate = currentBridge.mutateWorkshopCharacterRegexes;
        if (typeof mutate !== 'function') throw new Error('Native owner mutation capability unavailable');
        await (mutate as (input: unknown) => Promise<void>)({ target: staleRegexCapture.target, expectedRawRegexes: staleRegexCapture.rawRegexes, removals: [], updates: [], managedOrderIds: [] });
        throw new Error('The native owner accepted a stale Regex capture');
      } catch (error) {
        if (!(error instanceof Error) || Reflect.get(error, 'code') !== 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT') throw error;
        return { rejected: true };
      }
    },
  };
}
