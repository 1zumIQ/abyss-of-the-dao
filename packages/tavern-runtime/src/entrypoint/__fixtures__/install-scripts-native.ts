import { decodeWorkshopTavernSnapshotBytes } from '@daoyuan/domain/tavern';
import { nativeInstallClient } from './install-client';
import type { ScriptFixture, ScriptInstallTarget } from '../../../testing/install-input';

export function createScriptInstallHarness(sourceWindow: () => Window, fixture: ScriptFixture) {
  const benchmarkStages: { stage: string; at: number }[] = [];
  const client = nativeInstallClient(sourceWindow, fixture, {
    onBenchmarkStage: (stage) => benchmarkStages.push({ stage, at: performance.now() }),
  });
  return {
    capture: async () => (await client.capture()).snapshot,
    async apply(target: ScriptInstallTarget) {
      benchmarkStages.length = 0;
      benchmarkStages.push({ stage: 'apply-start', at: performance.now() });
      const captured = await client.capture();
      benchmarkStages.push({ stage: 'capture-end', at: performance.now() });
      const { terminal: result, proposed, plan } = await client.apply(captured, { target },
        () => benchmarkStages.push({ stage: 'prepare-end', at: performance.now() }));
      const resultSnapshot = result.type === 'result' ? decodeWorkshopTavernSnapshotBytes(result.snapshotBytes) : null;
      benchmarkStages.push({ stage: 'snapshot-decode-end', at: performance.now() });
      return { terminal: result.type === 'result' ? { ...result, snapshotBytes: undefined } : result,
        snapshot: resultSnapshot, proposed, plan, benchmarkStages: [...benchmarkStages] };
    },
  };
}
