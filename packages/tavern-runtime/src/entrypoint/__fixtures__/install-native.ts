/** Test-only protocol client. All mutation, signing verification and CAS are production owners. */
import { z } from 'zod';
import {
  decodeWorkshopTavernSnapshotBytes,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, workshopTavernApplyPlanSchemaV3, workshopTavernFrameMessageCodec,
  workshopTavernFrameMessageDataSchemaV3, workshopTavernObservedRegexSchemaV1, workshopTavernReplacementTargetSchemaV1,
  workshopTavernReleaseIdentitySchemaV1, type WorkshopTavernHostMessage, type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { verifyCardOriginal, type WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { WorkshopTavernController } from '../../controller';
import { workshopTavernWorldbookName } from '../../domain';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createWorkshopTransportArtifactVerifier } from '../../runtime';
import { createPublishedWorkshopTavernCoreCardSource } from '../../runtime/core-card-source';
import { runPromise } from '@daoyuan/effect-kit/run';
import type * as Effect from 'effect/Effect';

const bytes = z.array(z.number().int().min(0).max(255));
// The expected content of the replaced built-in creator, which preview names in a plan V3.
const expected = z.object({ contentSha256: z.string() });
// Version 2: the compiled creator is a patch-only package that replaces the built-in creator in place.
export const installFixtureSchema = z.object({
  schemaVersion: z.literal(2), kind: z.literal('daoyuan-creator-native-install'),
  publicKeyRegistry: workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  registry: workshopTavernApplyPlanSchemaV3.shape.registry,
  descriptorBytes: bytes, indexBytes: bytes,
  target: workshopTavernReplacementTargetSchemaV1,
  resolutions: z.array(z.object({ version: z.string(), creatorEntryIds: z.array(z.string()).length(1), installed: expected, restored: expected })),
  packages: z.array(z.object({ kind: z.enum(['creator', 'regular']), entryId: z.string(), contentVersion: z.number().int().positive(), release: workshopTavernReleaseIdentitySchemaV1, artifactBytes: bytes, releaseDocumentBytes: bytes })).length(2),
});
export type InstallFixture = z.infer<typeof installFixtureSchema>;

const CREATOR_SCRIPT_NAME = '开局创造人物2';

/**
 * Stands in for the Workshop-served card originals document: the built-in
 * creator's original is the unpatched Regex captured before installation, and
 * the production verifier accepts it only when it proves itself against the
 * published CardManifest entry. Restoring the patched creator needs it.
 */
function capturedCreatorOriginals(
  target: z.infer<typeof workshopTavernReplacementTargetSchemaV1>,
  pristine: () => WorkshopTavernObservedRegexV1 | null,
): WorkshopCardOriginalsReader {
  return {
    async load(card) {
      const regex = pristine();
      const entry = card.entries.find(({ entryId }) => entryId === target.entryId);
      if (regex === null || entry === undefined) return new Map();
      const content = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: { ...regex, enabled: entry.defaultEnabled } });
      const verified = await verifyCardOriginal(entry, { status: 'available', kind: 'regex', content: content as unknown as Record<string, never> }, digestSha256Hex);
      return verified === null ? new Map() : new Map([[target.entryId, verified]]);
    },
  };
}

/**
 * `originalCreator` is the unpatched built-in creator an earlier harness
 * captured before installing; a harness created after a reload needs it to
 * restore the original.
 */
export function createInstallHarness(sourceWindow: () => Window, input: unknown, version: string, originalCreator: unknown = null) {
  const fixture = installFixtureSchema.parse(input);
  const resolution = fixture.resolutions.find(item => item.version === version);
  if (!resolution) throw new Error('Missing resolved version');
  let pristineCreator = originalCreator === null ? null : workshopTavernObservedRegexSchemaV1.parse(originalCreator);
  const bridge = createWorkshopTavernOwnerBridge(sourceWindow());
  const adapter = createSillyTavernWorkshopAdapter(bridge);
  // The card is identified by its captured name, as preview pins it.
  const coreCardSource = createPublishedWorkshopTavernCoreCardSource({ originals: capturedCreatorOriginals(fixture.target, () => pristineCreator) });
  const controller = new WorkshopTavernController({ adapter, artifactVerifier: createWorkshopTransportArtifactVerifier(fixture.publicKeyRegistry), channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session', releaseId: 'local-acceptance', generation: 1, coreCardSource });
  let action = 0;
  const events: WorkshopTavernHostMessage[] = [];
  const send = async (message: Record<string, unknown>) => {
    const current: WorkshopTavernHostMessage[] = [];
    const data = workshopTavernFrameMessageDataSchemaV3.parse({ source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session', actionId: `install_action_${++action}`, ...message });
    await controller.handle(workshopTavernFrameMessageCodec.decode(workshopTavernFrameMessageCodec.encode(data)).data, event => { events.push(event); current.push(event); });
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
      const creatorRegex = snapshot.regexes.find(item => item.regex.scriptName === CREATOR_SCRIPT_NAME);
      if (!creatorRegex) throw new Error('Original creator is absent; use the unchanged source card');
      const installedReplacements = snapshot.installation?.replacements ?? [];
      // Before any patch the built-in creator is its own original.
      if (!installedReplacements.some(({ target }) => target.packageId === fixture.target.packageId && target.entryId === fixture.target.entryId)) {
        pristineCreator = creatorRegex.regex;
      }
      const signedContentVersion = (packageId: string) => fixture.packages.find(pkg => pkg.release.packageId === packageId)?.contentVersion ?? 1;
      const sourcePackages = snapshot.installation?.packages.map(pkg => ({
        release: { packageId: pkg.packageId, version: pkg.version, artifactSha256: pkg.artifactSha256, releaseDocumentSha256: pkg.releaseDocumentSha256 },
        contentVersion: signedContentVersion(pkg.packageId),
        entries: pkg.entries.map(entry => {
          const enabled = entry.kind === 'regex'
            ? snapshot.regexes.find(item => item.managed?.packageId === pkg.packageId && item.managed.entryId === entry.entryId)?.regex.enabled
            : snapshot.worldbookEntries.find(item => item.managed?.packageId === pkg.packageId && item.managed.entryId === entry.entryId)?.entry.enabled;
          if (enabled === undefined) throw new Error('Installed entry has no native readback');
          return { entryId: entry.entryId, kind: entry.kind, enabled };
        }),
        // The Ledger records each package's patches with the target they replace.
        patches: installedReplacements.flatMap(({ target, kind, declarations }) => declarations
          .filter(declaration => declaration.packageId === pkg.packageId && declaration.version === pkg.version)
          .map(declaration => ({ entryId: declaration.entryId, kind, target }))),
      })) ?? [];
      const selected = fixture.packages.filter(pkg => installed || pkg.kind === 'regular');
      const creator = fixture.packages.find(pkg => pkg.kind === 'creator')!;
      // The built-in creator keeps its native switch; only its body is patched or restored in place.
      const plan = workshopTavernApplyPlanSchemaV3.parse({ kind: 'source-target', snapshotId: snapshot.snapshotId, registry: fixture.registry,
        evidence: installed ? selected.map(pkg => pkg.release) : [],
        source: { packages: sourcePackages, cardRegexes: [], primaryWorldbooks: [], cardScripts: [],
          replacements: installedReplacements.map(({ target, kind, ownerVersion, declarations }) => ({ target, kind, ownerVersion, declarations })) },
        target: { packages: selected.map(pkg => ({
          release: { packageId: pkg.release.packageId, version: pkg.release.version, artifactSha256: pkg.release.artifact.sha256, releaseDocumentSha256: pkg.release.releaseDocumentSha256 }, installationOwnership: 'manual',
          contentVersion: pkg.contentVersion,
          entries: pkg.kind === 'creator' ? [] : [{ entryId: pkg.entryId, kind: 'worldbook', enabled: true, body: { mode: installed ? 'restore-signed' : 'preserve-current' } }],
          patches: pkg.kind === 'creator' ? [{ entryId: pkg.entryId, kind: 'regex', target: fixture.target }] : [],
        })), cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [{
          // The card's exact core version owns the built-in creator.
          target: fixture.target, kind: 'regex', ownerVersion: version,
          declarations: installed ? [{ packageId: creator.release.packageId, version: creator.release.version, entryId: creator.entryId }] : [],
          contentSha256: (installed ? resolution.installed : resolution.restored).contentSha256, write: 'reconcile',
        }] },
      });
      const prepared = await send({ type: 'prepare-apply', plan, registrySnapshot: { descriptorBytes: Uint8Array.from(fixture.descriptorBytes), indexBytes: Uint8Array.from(fixture.indexBytes) },
        artifacts: installed ? selected.map(pkg => ({ release: pkg.release, releaseDocumentBytes: Uint8Array.from(pkg.releaseDocumentBytes), artifactBytes: Uint8Array.from(pkg.artifactBytes) })) : [] });
      if (prepared.type !== 'prepared') throw new Error(`Native prepare failed: ${JSON.stringify(prepared)}`);
      const result = await send({ type: 'apply-prepared', previewId: prepared.previewId });
      if (result.type !== 'result') throw new Error(`Native apply failed: ${JSON.stringify(result)}`);
      const finalSnapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
      return { plan, snapshot: finalSnapshot, originalCreator: pristineCreator, managedWorldbookName: finalSnapshot.installation ? workshopTavernWorldbookName(finalSnapshot.installation.installationId) : null, events: events.map(event => 'snapshotBytes' in event ? { ...event, snapshotBytes: undefined } : event) };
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
