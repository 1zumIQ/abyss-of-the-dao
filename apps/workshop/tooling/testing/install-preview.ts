import { WorkshopPreviewSession } from '@daoyuan/previewer/workshop/client/session';
import type { PrepareInstall } from '@daoyuan/tavern-runtime/testing/install-input';

declare const workerSource: string;

export const prepare: PrepareInstall = async (fixture, { snapshot, snapshotBytes }, request) => {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const session = new WorkshopPreviewSession({
    workerFactory() {
      const worker = new Worker(url, { type: 'module' });
      worker.postMessage('creator' in request ? request.creator : null);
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
    const { projection } = await configure();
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
  return { proposed, plan, registrySnapshot, historicalDocuments,
    artifacts: releaseDocuments.map(({ release, bytes }) => {
      const pkg = fixture.packages.find(item => item.packageId === release.packageId && item.version === release.version);
      if (!pkg) throw new Error('Unrecognized fixture artifact');
      return { release, releaseDocumentBytes: bytes, artifactBytes: Uint8Array.from(pkg.artifactBytes) };
    }) };

  async function configure() {
    if ('creator' in request) {
      const creator = fixture.packages.find(pkg => 'kind' in pkg && pkg.kind === 'creator')!;
      return request.installed
        ? session.setPackageIntents(fixture.packages.map(({ packageId }) => ({ packageId, intent: { operation: 'add-unlocked' } })))
        : session.setPackageIntent(creator.packageId, { operation: 'remove' });
    }
    if (!request.target.length) {
      return session.setPackageIntents(snapshot.installation!.packages.map(({ packageId }) => ({
        packageId, intent: { operation: 'remove' },
      })));
    }
    const selected = request.target.map(item => {
      const release = fixture.packages.find(pkg => 'key' in pkg && pkg.key === item.release);
      if (!release) throw new Error(`Unknown fixture release ${item.release}`);
      return { ...release, choices: item.entries };
    });
    let state = await session.setPackageIntents(selected.map(({ packageId, version }) => ({
      packageId, intent: { operation: 'pin', version },
    })));
    for (const { packageId, version, choices } of selected) {
      for (const { entryId, enabled, restore } of choices) {
        if (restore) await session.applyPackageContent(packageId, version, { kind: 'restore-entry-original', entryId });
        state = await session.applyDirectSwitch({ kind: 'set-entry-enabled', owner: { kind: 'package', id: packageId }, entryId, enabled });
      }
    }
    return state;
  }
};
