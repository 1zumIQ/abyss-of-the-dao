import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@/modules/authoring/domain/editor-read-model';
import { updateDraftOpeningPresetsCommandSchemaV2 } from '@/modules/authoring/domain/section-mutations';
import { WorkshopAuthoringError } from '@/modules/authoring/domain/contracts';

const dependencies = vi.hoisted(() => ({
  withReadOnlyActor: vi.fn(),
  withMutationActor: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/modules/identity/server/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: { withReadOnlyActor: dependencies.withReadOnlyActor },
}));
vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({ withMutationActor: dependencies.withMutationActor }),
}));
vi.mock('@/modules/authoring/server/section-read-query', () => ({ readAuthoringOpeningPresets: dependencies.read }));
vi.mock('@/modules/authoring/server/section-mutations', () => ({ updateWorkshopDraftOpeningPresets: dependencies.update }));

import { GET, PUT } from '../drafts/[draftId]/opening-presets/route';
import { WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES } from './authoring-mutation-http';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
const actor = { profileId: '01890d57-02d8-7cc1-98a1-123456789aaa', publisherId: `pub_v1_${'a'.repeat(32)}`, status: 'active', roles: [] };
const path = `${origin}/workshop/api/drafts/${draftId}/opening-presets`;
const context = () => ({ params: Promise.resolve({ draftId }) });
const collection = {
  openingPresets: { [entryId]: { displayName: '道侣衣着', scope: 'partial' as const, values: { companion: { clothing: '' } } } },
  openingPresetOrder: [entryId],
};
let stored: WorkshopAuthoringOpeningPresetsReadModelV1;

function putRequest(body: unknown, headers: HeadersInit = {}) {
  return new Request(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('PUBLIC_SITE_ORIGIN', origin);
  stored = { draftId, revision: 3, openingPresets: {}, openingPresetOrder: [] };
  dependencies.withReadOnlyActor.mockImplementation(async (_request, callback) => ({ actor, result: await callback(actor, {}) }));
  dependencies.withMutationActor.mockImplementation(async (_request, callback) => {
    const decision = await callback(actor, {});
    if (decision.status !== 'commit') throw decision.error;
    return { actor, created: false, lookupKeyRotated: false, result: decision.value };
  });
  dependencies.read.mockImplementation(async () => stored);
  dependencies.update.mockImplementation(async (_actor, _transaction, input) => {
    const command = updateDraftOpeningPresetsCommandSchemaV2.parse(input);
    if (command.data.expectedRevision !== stored.revision) throw new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private revision detail');
    stored = { draftId: command.data.draftId, revision: stored.revision + 1, openingPresets: command.data.openingPresets, openingPresetOrder: command.data.openingPresetOrder };
    return { draftId, revision: stored.revision, changed: true, payloadBytes: 1024 };
  });
});

afterEach(() => { vi.unstubAllEnvs(); });

describe('Opening preset GET and PUT routes', () => {
  it('saves a v2 collection and serves the same values, omissions, ordering and revision on reload', async () => {
    const saved = await PUT(putRequest({ schemaVersion: 2, data: { expectedRevision: 3, ...collection } }), context());
    expect(saved.status).toBe(200);
    await expect(saved.json()).resolves.toMatchObject({ schemaVersion: 1, data: { draftId, revision: 4, changed: true } });
    const loaded = await GET(new Request(path), context());
    expect(loaded.status).toBe(200);
    expect(loaded.headers.get('Cache-Control')).toBe('private, no-store');
    await expect(loaded.json()).resolves.toEqual({ schemaVersion: 1, data: { draftId, revision: 4, ...collection } });
  });

  it('keeps the collection unchanged after a stale revision is submitted', async () => {
    await PUT(putRequest({ schemaVersion: 2, data: { expectedRevision: 3, ...collection } }), context());
    const stale = await PUT(putRequest({ schemaVersion: 2, data: { expectedRevision: 3, openingPresets: {}, openingPresetOrder: [] } }), context());
    expect(stale.status).toBe(409);
    await expect(stale.text()).resolves.not.toContain('private revision detail');
    const loaded = await GET(new Request(path), context());
    await expect(loaded.json()).resolves.toMatchObject({ data: collection });
  });

  it.each([
    ['legacy version', { schemaVersion: 1, data: { expectedRevision: 3, ...collection } }],
    ['future version', { schemaVersion: 3, data: { expectedRevision: 3, ...collection } }],
    ['missing order member', { schemaVersion: 2, data: { expectedRevision: 3, ...collection, openingPresetOrder: [] } }],
    ['duplicate order member', { schemaVersion: 2, data: { expectedRevision: 3, ...collection, openingPresetOrder: [entryId, entryId] } }],
  ])('rejects %s without changing the collection', async (_label, body) => {
    const response = await PUT(putRequest(body), context());
    expect(response.status).toBe(400);
    expect(stored.openingPresetOrder).toEqual([]);
  });

  it('rejects oversized wire input before consuming the body', async () => {
    const request = putRequest({ schemaVersion: 2, data: { expectedRevision: 3, ...collection } }, { 'Content-Length': String(WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES + 1) });
    const response = await PUT(request, context());
    expect(response.status).toBe(413);
    expect(request.bodyUsed).toBe(false);
    expect(stored.openingPresetOrder).toEqual([]);
  });

  it('keeps missing and unauthorized collections behind the same hidden response', async () => {
    dependencies.read.mockResolvedValueOnce(null);
    dependencies.withReadOnlyActor.mockResolvedValueOnce(null);
    const denied = await GET(new Request(path), context());
    const missing = await GET(new Request(path), context());
    expect(denied.status).toBe(404);
    expect(missing.status).toBe(404);
    await expect(denied.text()).resolves.not.toContain(draftId);
  });

  it('fails closed for a disabled zone and a foreign mutation origin', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    expect((await GET(new Request(path), context())).status).toBe(404);
    expect((await PUT(putRequest({ schemaVersion: 2, data: { expectedRevision: 3, ...collection } }), context())).status).toBe(404);
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    const foreign = await PUT(putRequest({ schemaVersion: 2, data: { expectedRevision: 3, ...collection } }, { Origin: 'https://elsewhere.example' }), context());
    expect(foreign.status).toBe(403);
    expect(stored.openingPresetOrder).toEqual([]);
  });
});
