import { describe, expect, it } from 'vitest';

// Runtime, caching and exported HTTP methods are deployment contracts. Keep
// their inventory here; handler suites own request/response behavior.
const routes: readonly Readonly<{
  path: string;
  load: () => Promise<Record<string, unknown>>;
  methods: readonly string[];
  maxDuration?: number;
  dynamic?: 'auto';
}>[] = [
  { path: 'admin/packages/[packageRecordId]/restore', load: () => import('../admin/packages/[packageRecordId]/restore/route'), methods: ['POST'] },
  { path: 'admin/packages/[packageRecordId]', load: () => import('../admin/packages/[packageRecordId]/route'), methods: ['DELETE'] },
  { path: 'admin/private-objects/[privateObjectId]/reprocess', load: () => import('../admin/private-objects/[privateObjectId]/reprocess/route'), methods: ['POST'] },
  { path: 'admin/private-objects', load: () => import('../admin/private-objects/route'), methods: ['GET'] },
  { path: 'admin/publication-cleanups/[cleanupBatchId]/reprocess', load: () => import('../admin/publication-cleanups/[cleanupBatchId]/reprocess/route'), methods: ['POST'] },
  { path: 'admin/publication-cleanups', load: () => import('../admin/publication-cleanups/route'), methods: ['GET'] },
  { path: 'admin/script-review-report-cleanups/[packageRecordId]/reprocess', load: () => import('../admin/script-review-report-cleanups/[packageRecordId]/reprocess/route'), methods: ['POST'] },
  { path: 'admin/script-review-report-cleanups', load: () => import('../admin/script-review-report-cleanups/route'), methods: ['GET'] },
  { path: 'admin/uploads/[uploadIntentId]/reprocess', load: () => import('../admin/uploads/[uploadIntentId]/reprocess/route'), methods: ['POST'] },
  { path: 'admin/uploads', load: () => import('../admin/uploads/route'), methods: ['GET'] },
  { path: 'assets/private/[privateObjectId]', load: () => import('../assets/private/[privateObjectId]/route'), methods: ['GET'] },
  { path: 'assets/upload-intents/[uploadIntentId]/attach', load: () => import('../assets/upload-intents/[uploadIntentId]/attach/route'), methods: ['POST'] },
  { path: 'assets/upload-intents/[uploadIntentId]/normalize', load: () => import('../assets/upload-intents/[uploadIntentId]/normalize/route'), methods: ['POST'], maxDuration: 300 },
  { path: 'assets/upload-intents', load: () => import('../assets/upload-intents/route'), methods: ['POST'] },
  { path: 'authoring/dashboard/packages', load: () => import('../authoring/dashboard/packages/route'), methods: ['GET'] },
  { path: 'authoring/dlcs', load: () => import('../authoring/dlcs/route'), methods: ['POST'] },
  { path: 'authoring/mods', load: () => import('../authoring/mods/route'), methods: ['POST'] },
  { path: 'authoring/packages/[packageRecordId]/next-version', load: () => import('../authoring/packages/[packageRecordId]/next-version/route'), methods: ['POST'] },
  { path: 'authoring/packages/[packageRecordId]', load: () => import('../authoring/packages/[packageRecordId]/route'), methods: ['DELETE'] },
  { path: 'authoring/submissions/[submissionId]/rejection', load: () => import('../authoring/submissions/[submissionId]/rejection/route'), methods: ['GET'] },
  { path: 'authoring/submissions/[submissionId]/revision', load: () => import('../authoring/submissions/[submissionId]/revision/route'), methods: ['POST'] },
  { path: 'drafts/[draftId]/assets/[assetId]/preview/[contentVersion]', load: () => import('../drafts/[draftId]/assets/[assetId]/preview/[contentVersion]/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/assets/[assetId]', load: () => import('../drafts/[draftId]/assets/[assetId]/route'), methods: ['DELETE', 'PATCH'] },
  { path: 'drafts/[draftId]/assets', load: () => import('../drafts/[draftId]/assets/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/asset-references', load: () => import('../drafts/[draftId]/asset-references/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/basic', load: () => import('../drafts/[draftId]/basic/route'), methods: ['GET', 'PUT'] },
  { path: 'drafts/[draftId]/cover', load: () => import('../drafts/[draftId]/cover/route'), methods: ['DELETE'] },
  { path: 'drafts/[draftId]/diff', load: () => import('../drafts/[draftId]/diff/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/editor', load: () => import('../drafts/[draftId]/editor/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/entries/[entryId]/conversion', load: () => import('../drafts/[draftId]/entries/[entryId]/conversion/route'), methods: ['POST'] },
  { path: 'drafts/[draftId]/entries/[entryId]', load: () => import('../drafts/[draftId]/entries/[entryId]/route'), methods: ['DELETE', 'GET', 'PUT'] },
  { path: 'drafts/[draftId]/entries/import', load: () => import('../drafts/[draftId]/entries/import/route'), methods: ['POST'] },
  { path: 'drafts/[draftId]/entries/recursion', load: () => import('../drafts/[draftId]/entries/recursion/route'), methods: ['POST'] },
  { path: 'drafts/[draftId]/entries', load: () => import('../drafts/[draftId]/entries/route'), methods: ['DELETE', 'GET', 'PATCH', 'POST'] },
  { path: 'drafts/[draftId]/entry-details', load: () => import('../drafts/[draftId]/entry-details/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/entry-order', load: () => import('../drafts/[draftId]/entry-order/route'), methods: ['PUT'] },
  { path: 'drafts/[draftId]/opening-presets', load: () => import('../drafts/[draftId]/opening-presets/route'), methods: ['GET', 'PUT'] },
  { path: 'drafts/[draftId]/readme', load: () => import('../drafts/[draftId]/readme/route'), methods: ['GET', 'PUT'] },
  { path: 'drafts/[draftId]/relations', load: () => import('../drafts/[draftId]/relations/route'), methods: ['GET', 'PUT'] },
  { path: 'authoring/entry-originals', load: () => import('../authoring/entry-originals/route'), methods: ['GET'] },
  { path: 'authoring/entry-targets', load: () => import('../authoring/entry-targets/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/resolution-preview', load: () => import('../drafts/[draftId]/resolution-preview/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/update-preview', load: () => import('../drafts/[draftId]/update-preview/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/style-order', load: () => import('../drafts/[draftId]/style-order/route'), methods: ['PUT'] },
  { path: 'drafts/[draftId]/styles/[styleName]', load: () => import('../drafts/[draftId]/styles/[styleName]/route'), methods: ['DELETE', 'GET', 'PUT'] },
  { path: 'drafts/[draftId]/styles', load: () => import('../drafts/[draftId]/styles/route'), methods: ['GET', 'POST'] },
  { path: 'drafts/[draftId]/submissions', load: () => import('../drafts/[draftId]/submissions/route'), methods: ['POST'], maxDuration: 300 },
  { path: 'drafts/[draftId]/validation-findings', load: () => import('../drafts/[draftId]/validation-findings/route'), methods: ['GET'] },
  { path: 'drafts/[draftId]/validation-runs', load: () => import('../drafts/[draftId]/validation-runs/route'), methods: ['POST'], maxDuration: 300 },
  { path: 'registry/dymod-keys', load: () => import('../registry/dymod-keys/route'), methods: ['GET', 'HEAD', 'OPTIONS'] },
  { path: 'registry/packages/[packageId]/releases/[version]/artifact', load: () => import('../registry/packages/[packageId]/releases/[version]/artifact/route'), methods: ['GET', 'HEAD'] },
  { path: 'registry/packages/[packageId]/releases/[version]/assets', load: () => import('../registry/packages/[packageId]/releases/[version]/assets/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases/[version]/entries', load: () => import('../registry/packages/[packageId]/releases/[version]/entries/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases/[version]/readme/raw', load: () => import('../registry/packages/[packageId]/releases/[version]/readme/raw/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases/[version]/readme', load: () => import('../registry/packages/[packageId]/releases/[version]/readme/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases/[version]/relations', load: () => import('../registry/packages/[packageId]/releases/[version]/relations/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases/[version]', load: () => import('../registry/packages/[packageId]/releases/[version]/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/releases', load: () => import('../registry/packages/[packageId]/releases/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]/wiki', load: () => import('../registry/packages/[packageId]/wiki/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages/[packageId]', load: () => import('../registry/packages/[packageId]/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/packages', load: () => import('../registry/packages/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/publishers/[publisherId]/packages', load: () => import('../registry/publishers/[publisherId]/packages/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/publishers/[publisherId]', load: () => import('../registry/publishers/[publisherId]/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'registry/targets', load: () => import('../registry/targets/route'), methods: ['GET', 'HEAD'], dynamic: 'auto' },
  { path: 'review/publications/[releasePublicationId]/attempts', load: () => import('../review/publications/[releasePublicationId]/attempts/route'), methods: ['POST'] },
  { path: 'review/publications/[releasePublicationId]', load: () => import('../review/publications/[releasePublicationId]/route'), methods: ['GET'] },
  { path: 'review/publications', load: () => import('../review/publications/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/assets/[assetId]/preview', load: () => import('../review/submissions/[submissionId]/assets/[assetId]/preview/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/decisions', load: () => import('../review/submissions/[submissionId]/decisions/route'), methods: ['POST'] },
  { path: 'review/submissions/[submissionId]/diff/change', load: () => import('../review/submissions/[submissionId]/diff/change/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/diff', load: () => import('../review/submissions/[submissionId]/diff/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/entries/[entryId]', load: () => import('../review/submissions/[submissionId]/entries/[entryId]/route'), methods: ['GET', 'HEAD'] },
  { path: 'review/submissions/[submissionId]/readme', load: () => import('../review/submissions/[submissionId]/readme/route'), methods: ['GET', 'HEAD'] },
  { path: 'review/submissions/[submissionId]', load: () => import('../review/submissions/[submissionId]/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/script-review/attempts', load: () => import('../review/submissions/[submissionId]/script-review/attempts/route'), methods: ['POST'] },
  { path: 'review/submissions/[submissionId]/script-review', load: () => import('../review/submissions/[submissionId]/script-review/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/section', load: () => import('../review/submissions/[submissionId]/section/route'), methods: ['GET'] },
  { path: 'review/submissions/[submissionId]/styles/[...stylePath]', load: () => import('../review/submissions/[submissionId]/styles/[...stylePath]/route'), methods: ['GET', 'HEAD'] },
  { path: 'review/submissions', load: () => import('../review/submissions/route'), methods: ['GET'] },
  { path: 'shares', load: () => import('../shares/route'), methods: ['POST'] },
  { path: 'validation-runs/[runId]', load: () => import('../validation-runs/[runId]/route'), methods: ['GET'] },
];

describe('Workshop Route Handler deployment contracts', () => {
  it.each(routes)('preserves runtime and HTTP methods for $path', async ({
    path, load, methods, maxDuration, dynamic = 'force-dynamic',
  }) => {
    const route = await load();
    expect(route.runtime, path).toBe('nodejs');
    expect(route.dynamic, path).toBe(dynamic);
    expect(Object.keys(route).filter((key) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/u.test(key)).sort(), path)
      .toEqual(methods);
    for (const method of methods) expect(route[method], `${path} ${method}`).toEqual(expect.any(Function));
    if (maxDuration !== undefined) expect(route.maxDuration, path).toBe(maxDuration);
  });
});
