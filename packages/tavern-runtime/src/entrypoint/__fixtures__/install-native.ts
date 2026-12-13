/** Test-only protocol client. All mutation, signing verification and CAS are production owners. */
import { z } from 'zod';
import {
  decodeWorkshopTavernSnapshotBytes, projectWorkshopTavernRegexObservableV1,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, workshopTavernApplyPlanSchemaV1, workshopTavernFrameMessageCodec,
  workshopTavernFrameMessageDataSchemaV1,
  workshopTavernReleaseIdentitySchemaV1, type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { WorkshopTavernController } from '../../controller';
import { workshopTavernWorldbookName } from '../../domain';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createWorkshopTransportArtifactVerifier } from '../../runtime';
import { runPromise } from '@daoyuan/effect-kit/run';
import type * as Effect from 'effect/Effect';

const bytes = z.array(z.number().int().min(0).max(255));
const selection = z.object({ coreVersion: z.string(), cardManifestHash: z.string(), selectedComponentIds: z.array(z.string()) });
export const installFixtureSchema = z.object({
  schemaVersion: z.literal(1), kind: z.literal('daoyuan-creator-native-install'),
  publicKeyRegistry: workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  registry: workshopTavernApplyPlanSchemaV1.shape.registry,
  descriptorBytes: bytes, indexBytes: bytes,
  resolutions: z.array(z.object({ version: z.string(), creatorEntryIds: z.array(z.string()).length(1), installed: selection, restored: selection })),
  packages: z.array(z.object({ kind: z.enum(['creator', 'regular']), entryId: z.string(), release: workshopTavernReleaseIdentitySchemaV1, artifactBytes: bytes, releaseDocumentBytes: bytes })).length(2),
});
export type InstallFixture = z.infer<typeof installFixtureSchema>;

export function createInstallHarness(sourceWindow: () => Window, input: unknown, version: string) {
  const fixture = installFixtureSchema.parse(input);
  const resolution = fixture.resolutions.find(item => item.version === version);
  if (!resolution) throw new Error('Missing resolved version');
  const bridge = createWorkshopTavernOwnerBridge(sourceWindow());
  const adapter = createSillyTavernWorkshopAdapter(bridge);
  const controller = new WorkshopTavernController({ adapter, artifactVerifier: createWorkshopTransportArtifactVerifier(fixture.publicKeyRegistry), channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session', releaseId: 'local-acceptance', generation: 1 });
  let action = 0;
  const events: WorkshopTavernHostMessage[] = [];
  const send = async (message: Record<string, unknown>) => {
    const current: WorkshopTavernHostMessage[] = [];
    // A shipped frame v1 message, read the way the host reads it.
    const data = workshopTavernFrameMessageDataSchemaV1.parse({ source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session', actionId: `install_action_${++action}`, ...message });
    await controller.handle(workshopTavernFrameMessageCodec.decode({ schemaVersion: 1, data }).data, event => { events.push(event); current.push(event); });
    const terminal = current.at(-1);
    if (!terminal) throw new Error('Controller did not return a terminal event');
    return terminal;
  };
  const capture = async () => {
    const terminal = await send({ type: 'capture-snapshot' });
    if (terminal.type !== 'snapshot') throw new Error(`Native capture failed: ${JSON.stringify(terminal)}`);
    return decodeWorkshopTavernSnapshotBytes(terminal.snapshotBytes);
  };
  let staleRegexCapture: Effect.Success<ReturnType<typeof adapter.captureCharacterRegexes>> | null = null;
  return {
    capture,
    async apply(installed: boolean) {
      const snapshot = await capture();
      if (installed) staleRegexCapture = await runPromise(adapter.captureCharacterRegexes());
      const original = snapshot.regexes.find(item => item.regex.scriptName === '开局创造人物2');
      if (!original) throw new Error('Original creator is absent; use the unchanged source card');
      const observable = projectWorkshopTavernRegexObservableV1(original.regex);
      if (observable.kind !== 'regex') throw new Error('Original creator is not observable');
      const cardRegex = { sourceId: original.sourceId, entryId: resolution.creatorEntryIds[0], componentId: null, sourceIdentity: { id: original.regex.id, scriptName: original.regex.scriptName }, enabled: original.regex.enabled, content: observable.content };
      const sourcePackages = snapshot.installation?.packages.map(pkg => ({
        release: { packageId: pkg.packageId, version: pkg.version, artifactSha256: pkg.artifactSha256, releaseDocumentSha256: pkg.releaseDocumentSha256 },
        entries: pkg.entries.map(entry => {
          const enabled = entry.kind === 'regex'
            ? snapshot.regexes.find(item => item.managed?.packageId === pkg.packageId && item.managed.entryId === entry.entryId)?.regex.enabled
            : snapshot.worldbookEntries.find(item => item.managed?.packageId === pkg.packageId && item.managed.entryId === entry.entryId)?.entry.enabled;
          if (enabled === undefined) throw new Error('Installed entry has no native readback');
          return { entryId: entry.entryId, kind: entry.kind, enabled };
        }),
      })) ?? [];
      const sourceSelection = snapshot.componentSelection === null ? null : { coreVersion: snapshot.componentSelection.coreVersion, cardManifestHash: snapshot.componentSelection.cardManifestHash, selectedComponentIds: snapshot.componentSelection.selectedComponentIds };
      const selected = fixture.packages.filter(pkg => installed || pkg.kind === 'regular');
      const plan = workshopTavernApplyPlanSchemaV1.parse({ kind: 'source-target', snapshotId: snapshot.snapshotId, registry: fixture.registry,
        evidence: installed ? selected.map(pkg => pkg.release) : [],
        source: { componentSelection: sourceSelection, packages: sourcePackages, cardRegexes: [cardRegex], primaryWorldbooks: [] },
        target: { componentSelection: installed ? resolution.installed : resolution.restored, packages: selected.map(pkg => ({
          release: { packageId: pkg.release.packageId, version: pkg.release.version, artifactSha256: pkg.release.artifact.sha256, releaseDocumentSha256: pkg.release.releaseDocumentSha256 }, installationOwnership: 'manual',
          entries: [{ entryId: pkg.entryId, kind: pkg.kind === 'creator' ? 'regex' : 'worldbook', enabled: true, body: { mode: installed ? 'restore-signed' : 'preserve-current' } }],
        })), cardRegexes: [{ ...cardRegex, enabled: !installed }], primaryWorldbooks: [] },
      });
      const prepared = await send({ type: 'prepare-apply', plan, registrySnapshot: { descriptorBytes: Uint8Array.from(fixture.descriptorBytes), indexBytes: Uint8Array.from(fixture.indexBytes) },
        artifacts: installed ? selected.map(pkg => ({ release: pkg.release, releaseDocumentBytes: Uint8Array.from(pkg.releaseDocumentBytes), artifactBytes: Uint8Array.from(pkg.artifactBytes) })) : [] });
      if (prepared.type !== 'prepared') throw new Error(`Native prepare failed: ${JSON.stringify(prepared)}`);
      const result = await send({ type: 'apply-prepared', previewId: prepared.previewId });
      if (result.type !== 'result') throw new Error(`Native apply failed: ${JSON.stringify(result)}`);
      const finalSnapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
      return { plan, snapshot: finalSnapshot, managedWorldbookName: finalSnapshot.installation ? workshopTavernWorldbookName(finalSnapshot.installation.installationId) : null, events: events.map(event => 'snapshotBytes' in event ? { ...event, snapshotBytes: undefined } : event) };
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
