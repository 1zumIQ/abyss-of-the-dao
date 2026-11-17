import { beforeEach, describe, expect, it, vi } from 'vitest';

import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { wikiEntryDocumentRevision } from '@daoyuan/wiki-authoring/publication';
import type { WikiEntryEditorState } from '@daoyuan/wiki-authoring/server/entry-editor';
import {
  WIKI_REVISION_CONFLICT_CODE,
  wikiEntryEditorResponseSchema,
  wikiEntryRevisionMutationResponseSchema,
  wikiPackageEntriesResponseSchema,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  WIKI_ENTRY_TEXT_LIMITS,
  type WikiEntryContent,
} from '@daoyuan/content/wiki-dataset/entry-content';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

const editor = vi.hoisted(() => ({
  readWikiEntryEditorState: vi.fn(),
  readWikiEntryHistory: vi.fn(),
  readWikiEntryRevision: vi.fn(),
  readWikiPackageEntries: vi.fn(),
}));
const revisions = vi.hoisted(() => ({
  acceptGeneratedWikiSummary: vi.fn(),
  restoreWikiEntryRevision: vi.fn(),
  saveWikiEntryRevision: vi.fn(),
  setWikiEntryVisibility: vi.fn(),
}));
vi.mock('@daoyuan/wiki-authoring/server/entry-editor', () => editor);
vi.mock('@daoyuan/wiki-authoring/server/entry-revisions', () => revisions);
// The module also composes the deployed handlers from these runtime seams.
vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({}),
}));
vi.mock('@/platform/database', () => ({ withWorkshopDb: vi.fn() }));
vi.mock('@/platform/registry/materialized-runtime', () => ({ loadWorkshopAvailableReleaseDocument: vi.fn() }));
vi.mock('#workshop/provider/blob', () => ({ createWorkshopBlobPlatform: vi.fn() }));
vi.mock('#workshop/provider/release-image-og', () => ({ deriveReleaseImageOg: vi.fn() }));
vi.mock('#workshop/provider/wiki-publication', () => ({
  readPublishedWikiEntryRevision: vi.fn(),
  requestWikiPublication: vi.fn(),
}));

const { createWikiEntryEditorHttpHandlers } = await import('./handlers');
type Dependencies = Parameters<typeof createWikiEntryEditorHttpHandlers>[0];

const entryId = '018f0000-0000-7000-8000-00000000000a';
const releaseId = '018f0000-0000-7000-8000-0000000000aa';
const headId = '018f0000-0000-7000-8000-0000000000b1';
const operationId = '018f0000-0000-7000-8000-0000000000c1';
const actor = '018f0000-0000-7000-8000-0000000000d1';
const packageId = 'dlc:daoyuan.example';
const packageRecordId = '018f0000-0000-7000-8000-0000000000e1';
const work = {
  packageRecordId,
  packageId,
  packageType: 'dlc' as const,
  title: 'Pack',
  publisher: null,
  firstPublishedAt: '2026-11-01T00:00:00.000Z',
  latestVersion: '1.0.0',
  releaseCount: 1,
  wikiEntryCount: 1,
  availability: 'available' as const,
  availabilityRevision: 0,
  availabilityUpdatedAt: '2026-11-01T00:00:00.000Z',
  unlistedBy: null,
};
const image = {
  url: 'https://objects.example/a.webp',
  width: 600,
  height: 900,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
  og: { url: 'https://objects.example/a.og-512w-q88.jpg', width: 512, height: 768 },
  theme: '夜行',
  tags: [],
};
const content: WikiEntryContent = {
  kind: 'lore',
  title: 'Sect',
  aliases: [],
  keywords: ['sect'],
  summary: 'A sect.',
  body: '# Sect',
  category: 'factions',
};
const headDocument = wikiEntryDocumentCodec.encode({
  ...content,
  id: `workshop:${entryId}`,
  images: [image],
  sources: [{ kind: 'workshop', releaseId, entryId, version: '1.0.0' }],
});
const releaseDocument = {
  entries: {
    [`entry_${entryId}`]: {
      type: 'worldbook',
      content: { displayName: 'Sect entry', worldbook: { keys: ['sect'], content: 'Source text' }, images: [] },
    },
  },
} as unknown as ReleaseDocument;
const release = { contentBaseUrl: 'https://objects.example/', document: releaseDocument };
const revision = {
  revisionId: headId,
  entryId,
  parentRevisionId: null,
  sourceReleaseId: releaseId,
  contentAuthor: 'human',
  contentAuthorProfileId: actor,
  contentModel: null,
  contentWritingRuleRevision: null,
  actorProfileId: actor,
  visibility: 'listed',
  createdAt: new Date('2026-11-10T00:00:00.000Z'),
} as const;

function state(overrides: Partial<WikiEntryEditorState> = {}): WikiEntryEditorState {
  const releaseView = { releaseId, version: '1.0.0', displayName: 'Pack' };
  return {
    entryId,
    packageRecordId,
    packageId,
    packageWithdrawn: false,
    latestRelease: { ...releaseView, containsEntry: true },
    initialSource: { ...releaseView, kind: 'lore' },
    head: { ...revision, document: headDocument, sourceVersion: '1.0.0', sourceAvailable: true },
    public: true,
    ...overrides,
  };
}

function handlers(overrides: Partial<Dependencies> = {}) {
  const dependencies = {
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    evaluateMutationRequest: vi.fn(() => ({ ok: true as const })),
    requireAccess: vi.fn(async () => undefined),
    readActorProfileId: vi.fn(async () => actor),
    database: ((operation: (database: never) => Promise<unknown>) => operation({} as never)) as Dependencies['database'],
    readWork: vi.fn(async () => work),
    loadRelease: vi.fn(async () => release),
    prepareImages: vi.fn(async () => ({
      entries: [{ entryId: `entry_${entryId}`, kind: 'worldbook' as const, images: [image], externalImageCount: 0 }],
      imageCount: 1,
      created: 1,
      reused: 0,
      pending: 0,
    })),
    requestPublication: vi.fn(async () => 'started' as const),
    readPublishedRevision: vi.fn(async () => wikiEntryDocumentRevision(headDocument)),
    ...overrides,
  } satisfies Dependencies;
  return { ...dependencies, http: createWikiEntryEditorHttpHandlers(dependencies) };
}

const entryParams = Promise.resolve({ entryId });

function post(data: unknown) {
  return new Request(`https://daoyuan.example/workshop/api/admin/wiki/entries/${entryId}/revisions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

function get(path = `entries/${entryId}`) {
  return new Request(`https://daoyuan.example/workshop/api/admin/wiki/${path}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  editor.readWikiEntryEditorState.mockResolvedValue(state());
  editor.readWikiEntryHistory.mockResolvedValue([{
    ...revision, title: 'Sect', sourceVersion: '1.0.0', actorName: 'Editor', contentAuthorName: 'Editor',
  }]);
  revisions.saveWikiEntryRevision.mockResolvedValue({
    status: 'selected', revision: { ...revision, revisionId: operationId },
  });
});

describe('Wiki entry revision selection', () => {
  it('requests publication only after an approved proposal is selected', async () => {
    const subject = handlers();
    const command = { operationId, base: headId, action: { type: 'accept_generated_summary', runId: releaseId } } as const;
    revisions.acceptGeneratedWikiSummary.mockResolvedValueOnce({ status: 'conflict', headRevisionId: releaseId });
    expect((await subject.http.selectRevision(post(command), entryParams)).status).toBe(409);
    expect(subject.requestPublication).not.toHaveBeenCalled();
    revisions.acceptGeneratedWikiSummary.mockResolvedValueOnce({
      status: 'selected', revision: { ...revision, revisionId: operationId },
    });
    expect((await subject.http.selectRevision(post(command), entryParams)).status).toBe(200);
    expect(subject.requestPublication).toHaveBeenCalledOnce();
  });

  it('writes a first revision against the prepared images of its source release', async () => {
    editor.readWikiEntryEditorState.mockResolvedValue(state({ head: null, public: false }));
    const subject = handlers({
      prepareImages: vi.fn()
        .mockResolvedValueOnce({ entries: [], imageCount: 30, created: 24, reused: 0, pending: 6 })
        .mockResolvedValueOnce({
          entries: [{ entryId: `entry_${entryId}`, kind: 'worldbook', images: [image], externalImageCount: 0 }],
          imageCount: 30, created: 6, reused: 24, pending: 0,
        }),
    });

    const response = await subject.http.selectRevision(
      post({ operationId, base: null, action: { type: 'save', content } }),
      entryParams,
    );

    expect(response.status).toBe(200);
    expect(wikiEntryRevisionMutationResponseSchema.parse(await response.json()).data)
      .toEqual({ revisionId: operationId, publication: 'started' });
    expect(subject.loadRelease).toHaveBeenCalledWith({ packageId, version: '1.0.0' });
    expect(subject.prepareImages).toHaveBeenCalledTimes(2);
    expect(revisions.saveWikiEntryRevision).toHaveBeenCalledWith(expect.anything(), {
      operationId, entryId, base: null, actorProfileId: actor, content, initial: { releaseId, images: [image] },
    });
    expect(subject.requestPublication).toHaveBeenCalledTimes(1);
  });

  it('saves over a head without reading the release', async () => {
    const subject = handlers();

    const response = await subject.http.selectRevision(
      post({ operationId, base: headId, action: { type: 'save', content } }),
      entryParams,
    );

    expect(response.status).toBe(200);
    expect(subject.loadRelease).not.toHaveBeenCalled();
    expect(revisions.saveWikiEntryRevision).toHaveBeenCalledWith(expect.anything(), {
      operationId, entryId, base: headId, actorProfileId: actor, content,
    });
  });

  // U+0001 is the costliest code unit in JSON: a six-byte escape.
  it.each(['道', '\u0001'])('accepts a body of %j at its limit, above the default request bound', async (unit) => {
    const subject = handlers();
    const longest = { ...content, body: unit.repeat(WIKI_ENTRY_TEXT_LIMITS.body) };

    const response = await subject.http.selectRevision(
      post({ operationId, base: headId, action: { type: 'save', content: longest } }),
      entryParams,
    );

    expect(response.status).toBe(200);
    expect(revisions.saveWikiEntryRevision).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ content: longest }),
    );
  });

  it('answers a conflict with 409 and starts no publication', async () => {
    revisions.setWikiEntryVisibility.mockResolvedValue({ status: 'conflict', headRevisionId: headId });
    const subject = handlers();

    const response = await subject.http.selectRevision(
      post({ operationId, base: operationId, action: { type: 'set_visibility', visibility: 'hidden' } }),
      entryParams,
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ data: { code: WIKI_REVISION_CONFLICT_CODE } });
    expect(subject.requestPublication).not.toHaveBeenCalled();
  });

  // A start that failed, and an environment without a Dataset namespace.
  it.each(['failed', 'unavailable'] as const)(
    'answers the committed revision when the publication request is %s',
    async (start) => {
      revisions.restoreWikiEntryRevision.mockResolvedValue({
        status: 'selected', revision: { ...revision, revisionId: operationId },
      });

      const response = await handlers({ requestPublication: vi.fn(async () => start) }).http.selectRevision(
        post({ operationId, base: headId, action: { type: 'restore', revisionId: headId } }),
        entryParams,
      );

      expect(response.status).toBe(200);
      expect(wikiEntryRevisionMutationResponseSchema.parse(await response.json()).data)
        .toEqual({ revisionId: operationId, publication: 'not_started' });
    },
  );

  it('maps unusable requests and sources without writing', async () => {
    editor.readWikiEntryEditorState.mockResolvedValue(state({ head: null, initialSource: null, public: false }));
    revisions.setWikiEntryVisibility.mockResolvedValue({ status: 'rejected', reason: 'visibility_unchanged' });
    const subject = handlers();
    const statusOf = async (data: unknown) => (await subject.http.selectRevision(post(data), entryParams)).status;

    // No available release holds the entry.
    expect(await statusOf({ operationId, base: null, action: { type: 'save', content } })).toBe(503);
    expect(await statusOf({
      operationId, base: headId, action: { type: 'set_visibility', visibility: 'listed' },
    })).toBe(400);
    expect(await statusOf({
      operationId, base: headId, action: { type: 'save', content: { ...content, category: 'a/b' } },
    })).toBe(400);
    expect(revisions.saveWikiEntryRevision).not.toHaveBeenCalled();
    expect(subject.requestPublication).not.toHaveBeenCalled();
  });

  it('requires moderation access and a browser mutation boundary', async () => {
    const denied = handlers({
      requireAccess: vi.fn(async () => { throw new WorkshopIdentityError('FORBIDDEN', 'denied'); }),
    });
    const crossSite = handlers({
      evaluateMutationRequest: vi.fn(() => ({ ok: false as const, reason: 'ORIGIN_MISMATCH' as never })),
    });
    const body = { operationId, base: headId, action: { type: 'save', content } };

    expect((await denied.http.selectRevision(post(body), entryParams)).status).toBe(403);
    expect((await crossSite.http.selectRevision(post(body), entryParams)).status).toBe(404);
    expect(revisions.saveWikiEntryRevision).not.toHaveBeenCalled();
  });
});

describe('Wiki entry editor reads', () => {
  it('returns the head, its source text, history and that the catalog shows it', async () => {
    const subject = handlers();

    const response = await subject.http.getEntry(get(), entryParams);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const { data } = wikiEntryEditorResponseSchema.parse(await response.json());
    expect(data).toMatchObject({
      kind: 'lore',
      public: true,
      published: 'live',
      head: {
        revision: { revisionId: headId, actorName: 'Editor', createdAt: '2026-11-10T00:00:00.000Z' },
        content,
        images: [{ url: image.url, theme: '夜行' }],
      },
      source: { version: '1.0.0', name: 'Sect entry', keys: ['sect'], text: 'Source text' },
      history: [{ revisionId: headId }],
    });
  });

  it('gives a character head its facets, and empty extras when the document has none', async () => {
    const character = {
      kind: 'character' as const, title: 'Lin', aliases: [], keywords: [], summary: '', body: 'Body',
      facets: { world: '玄天界', realmTier: '金丹期' },
    };
    const document = wikiEntryDocumentCodec.encode({
      ...character,
      id: `workshop:${entryId}`,
      images: [],
      sources: [{ kind: 'workshop', releaseId, entryId, version: '1.0.0' }],
    });
    editor.readWikiEntryEditorState.mockResolvedValue(state({
      initialSource: { releaseId, version: '1.0.0', displayName: 'Pack', kind: 'character' },
      head: { ...revision, document, sourceVersion: '1.0.0', sourceAvailable: true },
    }));

    const response = await handlers().http.getEntry(get(), entryParams);

    expect(wikiEntryEditorResponseSchema.parse(await response.json()).data.head?.content)
      .toEqual({ ...character, extras: {} });
  });

  it('compares the selection with what the catalog publishes', async () => {
    const publishedState = async (
      published: string | null | undefined,
      overrides: Partial<WikiEntryEditorState> = {},
    ) => {
      editor.readWikiEntryEditorState.mockResolvedValue(state(overrides));
      const subject = handlers({ readPublishedRevision: vi.fn(async () => published) });
      const response = await subject.http.getEntry(get(), entryParams);
      return wikiEntryEditorResponseSchema.parse(await response.json()).data.published;
    };
    const live = wikiEntryDocumentRevision(headDocument);

    expect(await publishedState('f'.repeat(64))).toBe('pending');
    expect(await publishedState(null)).toBe('pending');
    // Hidden or otherwise not public: the catalog should show nothing.
    expect(await publishedState(live, { public: false })).toBe('pending');
    expect(await publishedState(null, { public: false })).toBe('absent');
    expect(await publishedState(undefined)).toBe('unknown');
  });

  it('still answers when the source release cannot be read', async () => {
    const subject = handlers({
      loadRelease: vi.fn(async () => { throw new Error('registry unavailable'); }),
      readPublishedRevision: vi.fn(async () => { throw new Error('kv unavailable'); }),
    });

    const response = await subject.http.getEntry(get(), entryParams);

    expect(wikiEntryEditorResponseSchema.parse(await response.json()).data)
      .toMatchObject({ source: null, published: 'unknown', head: { content } });
  });

  it('heads a work\'s entries with the work and names them by the highest available release', async () => {
    editor.readWikiPackageEntries.mockResolvedValue({
      packageId,
      withdrawn: false,
      release: { releaseId, version: '1.0.0', displayName: 'Pack' },
      entries: [{
        entryId,
        kind: 'lore',
        head: {
          revisionId: headId, title: 'Sect', visibility: 'listed', contentAuthor: 'human',
          sourceReleaseId: '018f0000-0000-7000-8000-0000000000ab',
        },
      }],
    });
    const subject = handlers();

    const response = await subject.http.listPackageEntries(
      get(`packages/${packageRecordId}/entries`),
      Promise.resolve({ packageRecordId }),
    );

    expect(editor.readWikiPackageEntries).toHaveBeenCalledWith(expect.anything(), packageRecordId);
    expect(subject.readWork).toHaveBeenCalledWith(expect.any(Request), subject.environment, packageRecordId);
    const { data } = wikiPackageEntriesResponseSchema.parse(await response.json());
    expect(data.package).toEqual(work);
    expect(data.release).toEqual({ releaseId, version: '1.0.0', displayName: 'Pack' });
    expect(data.entries).toEqual([{
      entryId,
      kind: 'lore',
      name: 'Sect entry',
      head: { revisionId: headId, title: 'Sect', visibility: 'listed', contentAuthor: 'human', sourceCurrent: false },
    }]);
  });

  it('answers 404 for an unknown entry or a malformed ID', async () => {
    editor.readWikiEntryEditorState.mockResolvedValue(null);
    const subject = handlers();

    expect((await subject.http.getEntry(get(), entryParams)).status).toBe(404);
    expect((await subject.http.getEntry(get(), Promise.resolve({ entryId: 'not-a-uuid' }))).status).toBe(404);
    expect((await subject.http.listPackageEntries(
      get('packages/x/entries'), Promise.resolve({ packageRecordId: 'dlc%3Adaoyuan.example' }),
    )).status).toBe(404);
    editor.readWikiPackageEntries.mockResolvedValue({ packageId, withdrawn: false, release: null, entries: [] });
    expect((await handlers({ readWork: vi.fn(async () => null) }).http.listPackageEntries(
      get(`packages/${packageRecordId}/entries`), Promise.resolve({ packageRecordId }),
    )).status).toBe(404);
  });
});
