import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { versionImagesRefreshContract } from '../contract';

/**
 * Snapshot comparison only: managed-image synchronization stays the
 * separate, explicit `assets images sync`, and an unchanged snapshot needs
 * no CDN or source sweep at all.
 */
export default defineOperation(versionImagesRefreshContract, async (input, context) => {
  const refresh = await context.steps.run(input.fetch ? 'fetch-snapshot' : 'read-snapshot', () => context.subject.provision.refreshImages({
    series: input.series,
    ...(input.file ? { filePath: input.file } : {}),
    ...(input.revision ? { revision: input.revision } : {}),
    fetch: input.fetch,
    apply: input.apply,
  }, provisionContext(context)));
  const artifactPath = await context.artifacts.writeJson('image-snapshot.json', refresh);
  const newSources = refresh.sourceUrls.added.length;
  return {
    status: 'passed',
    artifactPath,
    data: {
      applied: input.apply && refresh.state !== 'reused',
      series: refresh.series,
      path: refresh.path,
      state: refresh.state,
      sourceRevision: refresh.sourceRevision,
      entities: {
        total: refresh.entityCount,
        added: refresh.entities.added.length,
        removed: refresh.entities.removed.length,
        changed: refresh.entities.changed.length,
      },
      sourceUrls: { added: newSources, removed: refresh.sourceUrls.removed.length },
      managedImages: newSources > 0 ? 'sync-required' : 'reused',
      ...(newSources > 0 ? { next: `daoyuan assets images sync --versions ${refresh.series}` } : {}),
    },
  };
});
