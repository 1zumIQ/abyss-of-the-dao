import { decodeWorkshopTavernSnapshotBytes } from '@daoyuan/domain/tavern';
import { nativeInstallClient } from './install-client';
import type { ScriptFixture } from './install-input';

/** One reviewed target package: a fixture release and the user's per-entry choices. */
export type ScriptInstallTarget = readonly Readonly<{
  release: string;
  entries: readonly Readonly<{ entryId: string; enabled: boolean; restore?: boolean }>[];
}>[];

export function createScriptInstallHarness(sourceWindow: () => Window, fixture: ScriptFixture, workerSource: string) {
  const release = (key: string) => {
    const found = fixture.packages.find(item => item.key === key);
    if (!found) throw new Error(`Unknown fixture release ${key}`);
    return found;
  };
  const benchmarkStages: { stage: string; at: number }[] = [];
  const client = nativeInstallClient(sourceWindow, fixture, workerSource, {
    onBenchmarkStage: (stage) => benchmarkStages.push({ stage, at: performance.now() }),
  });
  return {
    capture: async () => (await client.capture()).snapshot,
    async apply(target: ScriptInstallTarget) {
      benchmarkStages.length = 0;
      benchmarkStages.push({ stage: 'apply-start', at: performance.now() });
      const captured = await client.capture();
      benchmarkStages.push({ stage: 'capture-end', at: performance.now() });
      const selected = target.map(item => ({ ...release(item.release), choices: item.entries }));
      const { terminal: result, proposed, plan } = await client.apply(captured, null, async session => {
        if (!selected.length) {
          return session.setPackageIntents(captured.snapshot.installation!.packages.map(({ packageId }) => ({
            packageId, intent: { operation: 'remove' },
          })));
        }
        let state = await session.setPackageIntents(selected.map(({ packageId, version }) => ({
          packageId, intent: { operation: 'pin', version },
        })));
        for (const { packageId, version, choices } of selected) {
          for (const { entryId, enabled, restore } of choices) {
            if (restore) {
              state = await session.applyPackageContent(packageId, version, { kind: 'restore-entry-original', entryId });
            }
            state = await session.applyDirectSwitch({ kind: 'set-entry-enabled', owner: { kind: 'package', id: packageId }, entryId, enabled });
          }
        }
        return state;
      }, () => benchmarkStages.push({ stage: 'prepare-end', at: performance.now() }));
      const resultSnapshot = result.type === 'result' ? decodeWorkshopTavernSnapshotBytes(result.snapshotBytes) : null;
      benchmarkStages.push({ stage: 'snapshot-decode-end', at: performance.now() });
      return { terminal: result.type === 'result' ? { ...result, snapshotBytes: undefined } : result,
        snapshot: resultSnapshot, proposed, plan, benchmarkStages: [...benchmarkStages] };
    },
  };
}
