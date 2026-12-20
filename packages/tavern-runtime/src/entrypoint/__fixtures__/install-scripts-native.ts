/** Test-only protocol client for script packages. Mutation, verification and CAS stay with the production owners. */
import { z } from 'zod';
import {
  decodeWorkshopTavernSnapshotBytes, WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernApplyPlanSchemaV3, workshopTavernFrameMessageCodec, workshopTavernFrameMessageDataSchemaV3,
  workshopTavernReleaseIdentitySchemaV1,
  type WorkshopTavernHostMessage, type WorkshopTavernSnapshot,
} from '@daoyuan/domain/tavern';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { WorkshopTavernController } from '../../controller';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createWorkshopTransportArtifactVerifier } from '../../runtime';

const bytes = z.array(z.number().int().min(0).max(255));
export const scriptInstallFixtureSchema = z.object({
  schemaVersion: z.literal(1), kind: z.literal('daoyuan-script-native-install'),
  publicKeyRegistry: workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  registry: workshopTavernApplyPlanSchemaV3.shape.registry,
  descriptorBytes: bytes, indexBytes: bytes,
  entryIds: z.record(z.string(), z.string()),
  releases: z.array(z.object({
    key: z.string(), release: workshopTavernReleaseIdentitySchemaV1,
    entries: z.array(z.object({ entryId: z.string(), kind: z.enum(['worldbook', 'regex', 'script']), content: z.unknown() })),
    artifactBytes: bytes, releaseDocumentBytes: bytes,
  })),
});

/** One reviewed target package: a fixture release and the user's per-entry choices. */
export type ScriptInstallTarget = readonly Readonly<{
  release: string;
  entries: readonly Readonly<{ entryId: string; enabled: boolean; body: 'restore-signed' | 'preserve-current' }>[];
}>[];

export function createScriptInstallHarness(sourceWindow: () => Window, input: unknown) {
  const fixture = scriptInstallFixtureSchema.parse(input);
  const release = (key: string) => {
    const found = fixture.releases.find(item => item.key === key);
    if (!found) throw new Error(`Unknown fixture release ${key}`);
    return found;
  };
  // Like the Previewer, a plan package names its signed ReleaseDocument's
  // entry-content version; ReleaseDocument v1-v2 imply 1.
  const signedContentVersion = (packageId: string, version: string) => {
    const found = fixture.releases.find(item => item.release.packageId === packageId && item.release.version === version);
    if (!found) throw new Error(`Unknown fixture release ${packageId}@${version}`);
    const document = JSON.parse(new TextDecoder().decode(Uint8Array.from(found.releaseDocumentBytes))) as { contentVersion?: number };
    return document.contentVersion ?? 1;
  };
  // Like the Workshop page, every action reaches the controller through the frame codec.
  const benchmarkStages: { stage: string; at: number }[] = [];
  const controller = new WorkshopTavernController({
    adapter: createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(sourceWindow())),
    artifactVerifier: createWorkshopTransportArtifactVerifier(fixture.publicKeyRegistry),
    channelId: 'script_acceptance_channel', sessionNonce: 'script_acceptance_session', releaseId: 'local-acceptance', generation: 1,
    onBenchmarkStage: (stage) => benchmarkStages.push({ stage, at: performance.now() }),
  });
  let action = 0;
  const send = async (message: Record<string, unknown>) => {
    const events: WorkshopTavernHostMessage[] = [];
    const data = workshopTavernFrameMessageCodec.decode(workshopTavernFrameMessageCodec.encode(workshopTavernFrameMessageDataSchemaV3.parse({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: 'script_acceptance_channel', sessionNonce: 'script_acceptance_session',
      actionId: `script_action_${++action}`, ...message,
    }))).data;
    await controller.handle(data, event => { events.push(event); });
    const terminal = events.at(-1);
    if (!terminal) throw new Error('Controller did not return a terminal event');
    return terminal;
  };
  const capture = async (): Promise<WorkshopTavernSnapshot> => {
    const terminal = await send({ type: 'capture-snapshot' });
    if (terminal.type !== 'snapshot') throw new Error(`Native capture failed: ${JSON.stringify(terminal)}`);
    return decodeWorkshopTavernSnapshotBytes(terminal.snapshotBytes);
  };
  const installedEnabled = (snapshot: WorkshopTavernSnapshot, packageId: string, entryId: string, kind: string) => (
    kind === 'script'
      ? snapshot.scripts.find(item => item.managed?.packageId === packageId && item.managed.entryId === entryId)?.script.enabled
      : kind === 'regex'
        ? snapshot.regexes.find(item => item.managed?.packageId === packageId && item.managed.entryId === entryId)?.regex.enabled
        : snapshot.worldbookEntries.find(item => item.managed?.packageId === packageId && item.managed.entryId === entryId)?.entry.enabled
  );
  return {
    capture,
    /** Captures, plans the reviewed target against that capture, then prepares and applies it. */
    async apply(target: ScriptInstallTarget) {
      benchmarkStages.length = 0;
      benchmarkStages.push({ stage: 'apply-start', at: performance.now() });
      const snapshot = await capture();
      benchmarkStages.push({ stage: 'capture-end', at: performance.now() });
      const selected = target.map(item => ({ ...item, fixture: release(item.release) }));
      const evidence = selected.filter(item => item.entries.some(entry => entry.body === 'restore-signed')).map(item => item.fixture);
      const plan = workshopTavernApplyPlanSchemaV3.parse({
        kind: 'source-target', snapshotId: snapshot.snapshotId, registry: fixture.registry,
        evidence: evidence.map(item => item.release),
        source: {
          cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [],
          // Like the Previewer, the source names only entries whose content the capture recognized;
          // a Ledger entry without native content (for example a rewritten script ID) is drift.
          packages: (snapshot.installation?.packages ?? []).flatMap(pkg => {
            const entries = pkg.entries.flatMap(entry => {
              const enabled = installedEnabled(snapshot, pkg.packageId, entry.entryId, entry.kind);
              return enabled === undefined ? [] : [{ entryId: entry.entryId, kind: entry.kind, enabled }];
            });
            return entries.length === 0 ? [] : [{
              release: { packageId: pkg.packageId, version: pkg.version, artifactSha256: pkg.artifactSha256, releaseDocumentSha256: pkg.releaseDocumentSha256 },
              contentVersion: signedContentVersion(pkg.packageId, pkg.version),
              entries,
            }];
          }),
        },
        target: {
          cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [],
          packages: selected.map(item => ({
            release: { packageId: item.fixture.release.packageId, version: item.fixture.release.version, artifactSha256: item.fixture.release.artifact.sha256, releaseDocumentSha256: item.fixture.release.releaseDocumentSha256 },
            installationOwnership: 'manual',
            contentVersion: signedContentVersion(item.fixture.release.packageId, item.fixture.release.version),
            entries: item.entries.map(entry => ({
              entryId: entry.entryId, kind: item.fixture.entries.find(candidate => candidate.entryId === entry.entryId)!.kind,
              enabled: entry.enabled, body: { mode: entry.body },
            })),
          })),
        },
      });
      const prepared = await send({ type: 'prepare-apply', plan,
        registrySnapshot: { descriptorBytes: Uint8Array.from(fixture.descriptorBytes), indexBytes: Uint8Array.from(fixture.indexBytes) },
        artifacts: evidence.map(item => ({ release: item.release, releaseDocumentBytes: Uint8Array.from(item.releaseDocumentBytes), artifactBytes: Uint8Array.from(item.artifactBytes) })) });
      benchmarkStages.push({ stage: 'prepare-end', at: performance.now() });
      if (prepared.type !== 'prepared') return { terminal: prepared, snapshot: null };
      const result = await send({ type: 'apply-prepared', previewId: prepared.previewId });
      const resultSnapshot = result.type === 'result' ? decodeWorkshopTavernSnapshotBytes(result.snapshotBytes) : null;
      benchmarkStages.push({ stage: 'snapshot-decode-end', at: performance.now() });
      return { terminal: result.type === 'result' ? { ...result, snapshotBytes: undefined } : result,
        snapshot: resultSnapshot, benchmarkStages: [...benchmarkStages] };
    },
  };
}
