import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { getBrowserWorkshopTavernBridgeClient } from '@daoyuan/previewer/workshop/client/tavern-bridge';
import { reportWorkshopTavernActionFailure } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { initializeWorkshopBrowserObservability } from '@/platform/observability/client/bootstrap';

/** Drive the same bridge, failure notice and opt-in as an embedded Workshop. */
export function connect(dsn: string, consent: boolean) {
  function optIn() {
    writeErrorReportingPreference(true);
    if (!initializeWorkshopBrowserObservability(dsn, 'preview')) throw new Error('Reporter unavailable');
  }
  if (consent) optIn();
  const bridge = getBrowserWorkshopTavernBridgeClient(true);
  bridge.connect();
  let failure: ReturnType<typeof reportWorkshopTavernActionFailure> | undefined;
  return {
    status: () => bridge.getSnapshot().status,
    async apply() {
      const { snapshotId } = await bridge.captureSnapshot();
      const empty = { packages: [], cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [] };
      const prepared = await bridge.prepareApply({
        kind: 'source-target', snapshotId,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: 'c'.repeat(64) },
        evidence: [], source: empty, target: empty,
      }, () => ({ descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) }), []);
      try {
        await bridge.applyPrepared(prepared.previewId);
      } catch (error) {
        failure = reportWorkshopTavernActionFailure(error, 'apply');
        return failure.tavernChange;
      }
      throw new Error('Invalid settings response was accepted');
    },
    async sendCurrentFailure() {
      if (!failure?.upload) throw new Error('No current failure');
      optIn();
      await failure.upload();
    },
  };
}
