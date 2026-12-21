/** Test-only protocol client. All mutation, signing verification and CAS are production owners. */
import {
  decodeWorkshopTavernSnapshotBytes, WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, workshopTavernFrameMessageCodec,
  workshopTavernFrameMessageDataSchemaV3, type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import { WorkshopPreviewSession } from '@daoyuan/previewer/workshop/client/session';
import type { InstallVariant, ScriptFixture, PreviewInput } from './install-input';
import { createSillyTavernWorkshopAdapter } from '../../adapters';
import { createWorkshopTavernOwnerBridge } from '../owner-bridge';
import { createWorkshopTransportArtifactVerifier } from '../../runtime';
import { createPublishedWorkshopTavernCoreCardSource } from '../../runtime/core-card-source';
import { WorkshopTavernController } from '../../controller';

const identity = { channelId: 'install_acceptance_channel', sessionNonce: 'install_acceptance_session' };

export function nativeInstallClient(
  sourceWindow: () => Window, fixture: InstallVariant | ScriptFixture, workerSource: string,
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
    { snapshot, snapshotBytes }: Awaited<ReturnType<typeof capture>>,
    input: PreviewInput,
    configure: (session: WorkshopPreviewSession) => ReturnType<WorkshopPreviewSession['setPackageIntents']>,
    preparedAt?: () => void,
  ) {
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    const session = new WorkshopPreviewSession({
      workerFactory() {
        const worker = new Worker(url, { type: 'module' });
        worker.postMessage(input);
        return worker;
      },
      registryBytes: { async loadForWorker() {
        return { source: 'current', descriptorBytes: Uint8Array.from(fixture.descriptorBytes), indexBytes: Uint8Array.from(fixture.indexBytes) };
      } },
      registryResources: { async fetchReleaseDocuments(resources) {
        return resources.map(({ url }) => {
          const pkg = fixture.packages.find(item => new URL(url).pathname === '/' + item.pathname);
          if (!pkg) throw new Error('Unrecognized fixture ReleaseDocument');
          return Uint8Array.from(pkg.releaseDocumentBytes);
        });
      } },
    });
    const preview = async () => {
      await session.importTavernSnapshot({ snapshotId: snapshot.snapshotId, snapshotBytes });
      const { projection } = await configure(session);
      if (!projection.capabilities.tavernApply) throw new Error(`Preview rejected: ${JSON.stringify(projection.graph.verdict)}`);
      const draft = await session.createTavernApplyPlan(snapshot.snapshotId);
      return { ...draft.workerResponse, registrySnapshot: draft.copyRegistrySnapshot(),
        proposed: projection.packages.filter(pkg => pkg.proposed).map(pkg => pkg.packageId).sort() };
    };
    const { plan, registrySnapshot, releaseDocuments, historicalDocuments, proposed } = await preview().catch((error: unknown) => {
      if (error instanceof Error && 'failure' in error) throw new Error(JSON.stringify(error.failure), { cause: error });
      throw error;
    }).finally(() => {
      session.dispose();
      URL.revokeObjectURL(url);
    });
    const prepared = await send({ type: 'prepare-apply', plan, registrySnapshot, historicalDocuments,
      artifacts: releaseDocuments.map(({ release, bytes }) => {
        const pkg = fixture.packages.find(item => item.packageId === release.packageId && item.version === release.version);
        if (!pkg) throw new Error('Unrecognized fixture artifact');
        return { release, releaseDocumentBytes: bytes, artifactBytes: Uint8Array.from(pkg.artifactBytes) };
      }) });
    preparedAt?.();
    const terminal = prepared.type === 'prepared' ? await send({ type: 'apply-prepared', previewId: prepared.previewId }) : prepared;
    return { terminal, plan, proposed };
  }
  return { adapter, capture, apply, events };
}
