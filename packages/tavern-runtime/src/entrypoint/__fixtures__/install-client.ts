/** Test-only protocol client. All mutation, signing verification and CAS are production owners. */
import {
  decodeWorkshopTavernSnapshotBytes, WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, workshopTavernFrameMessageCodec,
  workshopTavernFrameMessageDataSchemaV3, type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import type { InstallVariant, ScriptFixture, PrepareInstall } from '../../../testing/install-input';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createWorkshopTransportArtifactVerifier } from '../../runtime';
import { createPublishedWorkshopTavernCoreCardSource } from '../../runtime/core-card-source';
import { WorkshopTavernController } from '../../controller';

declare const InstallPreview: { prepare: PrepareInstall };

const identity = { channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session' };

export function nativeInstallClient(
  sourceWindow: () => Window, fixture: InstallVariant | ScriptFixture,
  options: Pick<ConstructorParameters<typeof WorkshopTavernController>[0], 'onBenchmarkStage' | 'coreCardSource'>,
) {
  const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(sourceWindow()));
  const controller = new WorkshopTavernController({
    ...identity, adapter, artifactVerifier: createWorkshopTransportArtifactVerifier(fixture.publicKeyRegistry),
    releaseId: 'local-acceptance', generation: 1, coreCardSource: createPublishedWorkshopTavernCoreCardSource(), ...options,
  });
  let action = 0;
  const summarize = (event: WorkshopTavernHostMessage) => 'snapshotBytes' in event ? { ...event, snapshotBytes: undefined } : event;
  const events: ReturnType<typeof summarize>[] = [];
  const send = async (message: Record<string, unknown>) => {
    const current: WorkshopTavernHostMessage[] = [];
    const data = workshopTavernFrameMessageDataSchemaV3.parse({ source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, ...identity, actionId: `install_action_${++action}`, ...message });
    await controller.handle(workshopTavernFrameMessageCodec.decode(workshopTavernFrameMessageCodec.encode(data)).data, event => {
      events.push(summarize(event));
      current.push(event);
    });
    const terminal = current.at(-1);
    if (!terminal) throw new Error('Controller did not return a terminal event');
    return terminal;
  };
  const capture = async () => {
    events.length = 0;
    const event = await send({ type: 'capture-snapshot' });
    if (event.type !== 'snapshot') throw new Error(`Native capture failed: ${JSON.stringify(event)}`);
    return { snapshot: decodeWorkshopTavernSnapshotBytes(event.snapshotBytes), snapshotBytes: event.snapshotBytes };
  };
  async function apply(
    captured: Awaited<ReturnType<typeof capture>>,
    request: Parameters<PrepareInstall>[2],
    preparedAt?: () => void,
  ) {
    const { proposed, ...message } = await InstallPreview.prepare(fixture, captured, request);
    const { plan } = message;
    const prepared = await send({ type: 'prepare-apply', ...message });
    preparedAt?.();
    const terminal = prepared.type === 'prepared' ? await send({ type: 'apply-prepared', previewId: prepared.previewId }) : prepared;
    return { terminal, plan, proposed };
  }
  return { adapter, capture, apply, events };
}
