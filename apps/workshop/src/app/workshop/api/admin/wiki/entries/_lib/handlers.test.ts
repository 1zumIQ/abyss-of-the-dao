import { beforeEach, describe, expect, it, vi } from 'vitest';

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { readWikiEntryRevisionDocument } from '@daoyuan/wiki-authoring/publication';
import type { WikiEntryEditorState } from '@daoyuan/wiki-authoring/server/entry-editor';
import {
  WIKI_REVISION_CONFLICT_CODE,
  wikiEntryEditorResponseSchema,
  wikiEntryRevisionMutationResponseSchema,
  wikiPackageEntriesResponseSchema,
} from '@daoyuan/workshop-administration/domain';
import {
  WIKI_ENTRY_TEXT_LIMITS,
  type WikiEntryContent,
} from '@daoyuan/content/wiki-dataset/entry-content';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  enabledWorkshopEnvironment,
  expectPrivateNoStore,
  fromForeignOrigin,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

const editor = vi.hoisted(() => ({
  readWikiEntryEditorState: vi.fn(),
  readWikiEntryEditor: vi.fn(),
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
  requestWikiEditorPublication: vi.fn(),
}));

const { createWikiEntryEditorHttpHandlers } = await import('./handlers');
type Dependencies = Parameters<typeof createWikiEntryEditorHttpHandlers>[0];

const entryId = '018f0000-0000-7000-8000-00000000000a';
const releaseId = '018f0000-0000-7000-8000-0000000000aa';
const headId = '018f0000-0000-7000-8000-0000000000b1';
const operationId = '018f0000-0000-7000-8000-0000000000c1';
const actor = '018f0000-0000-7000-8000-0000000000d1';
const moderator: WorkshopActor = {
  profileId: actor, publisherId: `pub_v1_${'a'.repeat(32)}`, status: 'active', roles: ['moderator'],
};
const snapshot = {} as WorkshopDatabaseTransaction;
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

function editorView(overrides: Partial<WikiEntryEditorState> = {}) {
  return {
    state: state(overrides),
    history: [{ ...revision, title: 'Sect', sourceVersion: '1.0.0', actorName: 'Editor', contentAuthorName: 'Editor' }],
  };
}

function handlers(overrides: Partial<Dependencies> = {}) {
  const dependencies = {
    environment: enabledWorkshopEnvironment,
    requireAccess: vi.fn(async () => actor),
    database: ((operation: (database: never) => Promise<unknown>) => operation({} as never)) as Dependencies['database'],
    readAsModerator: (_request, _environment, read) => read(moderator, snapshot),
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
    readPublishedRevision: vi.fn(async () => readWikiEntryRevisionDocument(headDocument)!.revision),
    ...overrides,
  } satisfies Dependencies;
  return { ...dependencies, http: createWikiEntryEditorHttpHandlers(dependencies) };
}

const entryParams = Promise.resolve({ entryId });

function post(data: unknown) {
  return jsonMutationRequest(
    `/workshop/api/admin/wiki/entries/${entryId}/revisions`,
    { schemaVersion: 1, data },
  );
}

function get(path = `entries/${entryId}`) {
  return workshopRequest(`/workshop/api/admin/wiki/${path}`);
}

const reporter = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  installWorkshopFailureReporter(reporter);
  editor.readWikiEntryEditorState.mockResolvedValue(state());
  editor.readWikiEntryEditor.mockResolvedValue(editorView());
  revisions.saveWikiEntryRevision.mockResolvedValue({
    status: 'selected', revision: { ...revision, revisionId: operationId },
  });
});

type EditorHttp = ReturnType<typeof createWikiEntryEditorHttpHandlers>;

describe.each([
  ['selectRevision', () => post({ operationId, base: headId, action: { type: 'save', content } }),
    (http: EditorHttp, request: Request, params: Promise<Readonly<Record<string, string>>>) => (
      http.selectRevision(request, params)
    )],
  ['getEntry', () => get(),
    (http: EditorHttp, request: Request, params: Promise<Readonly<Record<string, string>>>) => (
      http.getEntry(request, params)
    )],
  ['listPackageEntries', () => get(`packages/${packageRecordId}/entries`),
    (http: EditorHttp, request: Request, params: Promise<Readonly<Record<string, string>>>) => (
      http.listPackageEntries(request, params)
    )],
] as const)('Wiki entry %s zone gate', (_name, buildRequest, call) => {
  it('fails closed before access, params, or body', async () => {
    const subject = handlers({ environment: inexactZoneFlagEnvironment });
    const params = unobservedParams();
    const request = buildRequest();

    const response = await call(subject.http, request, params);

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(params.then).not.toHaveBeenCalled();
    expect(subject.requireAccess).not.toHaveBeenCalled();
  });
});

describe('Wiki entry revision selection', () => {
  it('approves the named run against the reviewed head, then requests publication', async () => {
    const subject = handlers();
    const runId = '018f0000-0000-7000-8000-0000000000f1';
    revisions.acceptGeneratedWikiSummary.mockResolvedValueOnce({
      status: 'selected', revision: { ...revision, revisionId: operationId },
    });
    const command = { operationId, base: headId, action: { type: 'accept_generated_summary', runId } };
    expect((await subject.http.selectRevision(post(command), entryParams)).status).toBe(200);
    expect(revisions.acceptGeneratedWikiSummary).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      entryId, runId, base: headId, actorProfileId: actor,
    });
    expect(subject.requestPublication).toHaveBeenCalledExactlyOnceWith([entryId]);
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

  it('writes a first revision while images of other entries are still missing derivatives', async () => {
    editor.readWikiEntryEditorState.mockResolvedValue(state({ head: null, public: false }));
    const own = { entryId: `entry_${entryId}`, kind: 'worldbook' as const, images: [image], externalImageCount: 0 };
    const subject = handlers({
      prepareImages: vi.fn(async (_release, wanted) => wanted === own.entryId
        ? { entries: [own], imageCount: 1, created: 1, reused: 0, pending: 0 }
        : { entries: [own], imageCount: 400, created: 24, reused: 0, pending: 376 }),
    });

    const response = await subject.http.selectRevision(
      post({ operationId, base: null, action: { type: 'save', content } }),
      entryParams,
    );

    expect(response.status).toBe(200);
    expect(revisions.saveWikiEntryRevision).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ initial: { releaseId, images: [image] } }),
    );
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

  it('answers the committed revision when no publication run started', async () => {
    revisions.restoreWikiEntryRevision.mockResolvedValue({
      status: 'selected', revision: { ...revision, revisionId: operationId },
    });

    const response = await handlers({ requestPublication: vi.fn(async () => 'not_started' as const) }).http.selectRevision(
      post({ operationId, base: headId, action: { type: 'restore', revisionId: headId } }),
      entryParams,
    );

    expect(response.status).toBe(200);
    expect(wikiEntryRevisionMutationResponseSchema.parse(await response.json()).data)
      .toEqual({ revisionId: operationId, publication: 'not_started' });
  });

  it('answers 503 without writing when no available release holds a first revision\'s entry', async () => {
    editor.readWikiEntryEditorState.mockResolvedValue(state({ head: null, initialSource: null, public: false }));
    const subject = handlers();

    const response = await subject.http.selectRevision(
      post({ operationId, base: null, action: { type: 'save', content } }),
      entryParams,
    );

    expect(response.status).toBe(503);
    expect(reporter).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ _tag: 'WikiEntrySourceUnavailable', reason: 'release_not_listed' }),
      expect.objectContaining({ operation: 'select_wiki_entry_revision', httpStatus: 503 }),
      expect.any(Request),
    );
    expect(revisions.saveWikiEntryRevision).not.toHaveBeenCalled();
    expect(subject.requestPublication).not.toHaveBeenCalled();
  });

  it.each([
    ['an unchanged visibility', { type: 'set_visibility', visibility: 'listed' }],
    ['an invalid category', { type: 'save', content: { ...content, category: 'a/b' } }],
  ])('rejects %s with 400 and starts no publication', async (_label, action) => {
    revisions.setWikiEntryVisibility.mockResolvedValue({ status: 'rejected', reason: 'visibility_unchanged' });
    const subject = handlers();

    const response = await subject.http.selectRevision(post({ operationId, base: headId, action }), entryParams);

    expect(response.status).toBe(400);
    expect(revisions.saveWikiEntryRevision).not.toHaveBeenCalled();
    expect(subject.requestPublication).not.toHaveBeenCalled();
  });

  it.each([
    ['moderation access is denied', (request: Request) => request, {
      requireAccess: vi.fn(async () => { throw new WorkshopIdentityError('FORBIDDEN', 'denied'); }),
    }, 403],
    ['the browser mutation boundary refuses the origin', fromForeignOrigin, {}, 404],
  ] as const)('writes nothing when %s', async (_label, sent, overrides, status) => {
    const request = sent(post({ operationId, base: headId, action: { type: 'save', content } }));

    const response = await handlers(overrides).http.selectRevision(request, entryParams);

    expect(response.status).toBe(status);
    expect(request.bodyUsed).toBe(false);
    expect(revisions.saveWikiEntryRevision).not.toHaveBeenCalled();
  });
});

describe('Wiki entry editor reads', () => {
  it('returns the head, its source text, history and that the catalog shows it', async () => {
    const subject = handlers();

    const response = await subject.http.getEntry(get(), entryParams);

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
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
    editor.readWikiEntryEditor.mockResolvedValue(editorView({
      initialSource: { releaseId, version: '1.0.0', displayName: 'Pack', kind: 'character' },
      head: { ...revision, document, sourceVersion: '1.0.0', sourceAvailable: true },
    }));

    const response = await handlers().http.getEntry(get(), entryParams);

    expect(wikiEntryEditorResponseSchema.parse(await response.json()).data.head?.content)
      .toEqual({ ...character, extras: {} });
  });

  // Hidden or otherwise not public: the catalog should show nothing.
  it.each([
    ['another publication', 'f'.repeat(64), true, 'pending'],
    ['no publication', null, true, 'pending'],
    ['the head published while hidden', 'head', false, 'pending'],
    ['nothing published while hidden', null, false, 'absent'],
    ['an unreadable publication', undefined, true, 'unknown'],
  ] as const)('compares the selection with %s in the catalog', async (_label, published, isPublic, expected) => {
    editor.readWikiEntryEditor.mockResolvedValue(editorView({ public: isPublic }));
    const revisionOf = published === 'head' ? readWikiEntryRevisionDocument(headDocument)!.revision : published;
    const subject = handlers({ readPublishedRevision: vi.fn(async () => revisionOf) });

    const response = await subject.http.getEntry(get(), entryParams);

    expect(wikiEntryEditorResponseSchema.parse(await response.json()).data.published).toBe(expected);
  });

  it('still answers when the source release cannot be read', async () => {
    const subject = handlers({
      loadRelease: vi.fn(async () => { throw new Error('registry unavailable'); }),
      readPublishedRevision: vi.fn(async () => { throw new Error('kv unavailable'); }),
    });

    const request = get();
    const response = await subject.http.getEntry(request, entryParams);

    expect(wikiEntryEditorResponseSchema.parse(await response.json()).data)
      .toMatchObject({ source: null, published: 'unknown', head: { content } });
    for (const operation of ['load_wiki_entry_source', 'read_wiki_published_revision']) {
      expect(reporter).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ operation }), request);
    }
  });

  it('heads a work\'s entries with the work and names them by the highest available release', async () => {
    editor.readWikiPackageEntries.mockResolvedValue({
      release: { releaseId, version: '1.0.0', displayName: 'Pack' },
      entries: [{
        entryId,
        kind: 'lore',
        head: {
          revisionId: headId, title: 'Sect', visibility: 'listed', contentAuthor: 'human',
          sourceCurrent: false,
        },
      }],
    });
    const subject = handlers();

    const response = await subject.http.listPackageEntries(
      get(`packages/${packageRecordId}/entries`),
      Promise.resolve({ packageRecordId }),
    );

    expect(editor.readWikiPackageEntries).toHaveBeenCalledWith(snapshot, packageRecordId);
    expect(subject.readWork).toHaveBeenCalledWith(moderator, snapshot, packageRecordId);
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

  it.each([
    ['an unknown entry', entryParams],
    ['a malformed entry ID', Promise.resolve({ entryId: 'not-a-uuid' })],
  ])('answers 404 for %s', async (_label, params) => {
    editor.readWikiEntryEditor.mockResolvedValue(null);

    expect((await handlers().http.getEntry(get(), params)).status).toBe(404);
  });

  it('denies access before resolving package identifiers or loading a release', async () => {
    const params = unobservedParams();
    const subject = handlers({ readAsModerator: async () => { throw new WorkshopIdentityError('FORBIDDEN', 'denied'); } });

    const response = await subject.http.listPackageEntries(get('packages/x/entries'), params);

    expect(response.status).toBe(403);
    expect(params.then).not.toHaveBeenCalled();
    expect(subject.loadRelease).not.toHaveBeenCalled();
  });

  it('answers 404 for a malformed package record ID', async () => {
    const response = await handlers().http.listPackageEntries(
      get('packages/x/entries'), Promise.resolve({ packageRecordId: 'dlc%3Adaoyuan.example' }),
    );

    expect(response.status).toBe(404);
    expect(editor.readWikiPackageEntries).not.toHaveBeenCalled();
  });

  it('answers 404 for a package whose work cannot be read', async () => {
    const response = await handlers({ readWork: vi.fn(async () => null) }).http.listPackageEntries(
      get(`packages/${packageRecordId}/entries`), Promise.resolve({ packageRecordId }),
    );

    expect(response.status).toBe(404);
  });
});
