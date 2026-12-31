import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiGenerationResponseCodec } from '@daoyuan/workshop-administration/domain';
import { runWorkshopWikiGenerationOperation, startWorkshopWikiGeneration } from '#workshop/provider/wiki-generation';

import { POST } from './route';

const { readActor } = vi.hoisted(() => ({ readActor: vi.fn() }));
vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({ readActor }),
}));
vi.mock('@/platform/database', () => ({ withWorkshopDb: vi.fn() }));
vi.mock('@/platform/registry/materialized-runtime', () => ({ loadWorkshopAvailableReleaseDocument: vi.fn() }));
vi.mock('#workshop/provider/wiki-publication', () => ({ requestWikiEditorPublication: vi.fn() }));
vi.mock('#workshop/provider/wiki-generation', () => ({
  startWorkshopWikiGeneration: vi.fn(), runWorkshopWikiGenerationOperation: vi.fn(),
}));

const ACTOR = '018f0000-0000-7000-8000-000000000001';
const ENTRY = '018f0000-0000-7000-8000-00000000000a';
const SDK_REVISION = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';

const ready: WikiGenerationStart = {
  status: 'ready',
  packageId: 'dlc:daoyuan.example',
  model: 'anthropic:direct/writer@default',
  sdkRevision: SDK_REVISION,
  runs: [{
    release: { releaseId: '018f0000-0000-7000-8000-000000000002', version: '1.0.0' },
    fallback: false,
    entries: 13,
    kept: { human: 1, hidden: 0, newer_source: 2, unchanged_source: 0, in_progress: 0 },
    runId: '018f0000-0000-7000-8000-000000000003',
    lanes: [
      { lane: 0, groups: 1, entries: 12, workflowRunId: 'wiki-generation-018f0000-0000-7000-8000-000000000003-0' },
      { lane: 1, groups: 1, entries: 1, workflowRunId: 'wiki-generation-018f0000-0000-7000-8000-000000000003-1' },
    ],
  }],
};

const origin = 'https://daoyuan.example';
const token = Buffer.alloc(32, 1).toString('base64url');

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('PUBLIC_SITE_ORIGIN', origin);
  vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID', ACTOR);
  vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_TOKEN', token);
  readActor.mockResolvedValue({ profileId: ACTOR, roles: ['admin'], status: 'active' });
  vi.mocked(startWorkshopWikiGeneration).mockResolvedValue(ready);
});
afterEach(() => vi.unstubAllEnvs());

function post(data: unknown) {
  return new Request(`${origin}/workshop/api/admin/wiki/generation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

describe('Wiki generation start', () => {
  it('replays the client operation with the recorded dispatch outcome', async () => {
    const data = { packageId: ready.packageId, apply: true, rewrite: true };
    const key = '018f0000-0000-7000-8000-00000000000c';
    vi.mocked(runWorkshopWikiGenerationOperation).mockImplementation(async (identity, read) => {
      expect(identity).toEqual({ id: key, actorProfileId: ACTOR, command: 'generate', input: data });
      return read(wikiGenerationResponseCodec.encode(ready), new Set([ready.runs[0]!.lanes[0]!.workflowRunId!]));
    });
    const request = post(data);
    request.headers.set('Idempotency-Key', key);
    const response = await POST(request);
    expect(wikiGenerationResponseCodec.decode(await response.json()).data).toMatchObject({
      runs: [{ runId: ready.runs[0]!.runId, lanes: [
        { workflowRunId: null }, { workflowRunId: ready.runs[0]!.lanes[1]!.workflowRunId },
      ] }],
    });
    expect(startWorkshopWikiGeneration).not.toHaveBeenCalled();
  });

  it('starts the run of a package as the request\'s actor and returns its lanes', async () => {
    const response = await POST(post({ packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(wikiGenerationResponseCodec.decode(await response.json()).data).toEqual(ready);
    expect(startWorkshopWikiGeneration).toHaveBeenCalledWith({
      packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true,
      origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null },
    });
  });

  it('reports why no run can start', async () => {
    vi.mocked(startWorkshopWikiGeneration).mockResolvedValue({
      status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'],
    });
    const response = await POST(post({ packageId: 'dlc:daoyuan.example', apply: false }));
    expect(response.status).toBe(200);
    expect(wikiGenerationResponseCodec.decode(await response.json()).data)
      .toEqual({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] });
  });

  it('answers 404 for an unknown package', async () => {
    vi.mocked(startWorkshopWikiGeneration).mockResolvedValue({ status: 'not_found' });
    expect((await POST(post({ packageId: 'dlc:daoyuan.none', apply: true }))).status).toBe(404);
  });

  it.each([
    ['an unknown field', { packageId: 'dlc:daoyuan.example', apply: true, force: true }],
    ['no apply', { packageId: 'dlc:daoyuan.example' }],
    ['an empty entry list', { packageId: 'dlc:daoyuan.example', apply: true, entryIds: [] }],
    ['an entry that is not a UUID', { packageId: 'dlc:daoyuan.example', apply: true, entryIds: ['entry_1'] }],
    ['an invalid package ID', { packageId: 'example', apply: true }],
  ])('refuses %s before starting anything', async (_case, data) => {
    expect((await POST(post(data))).status).toBe(400);
    expect(startWorkshopWikiGeneration).not.toHaveBeenCalled();
  });

  it.each([null, { profileId: ACTOR, roles: [], status: 'active' }])(
    'refuses an operator without an authorized profile (%j)', async (actor) => {
      readActor.mockResolvedValue(actor);
      expect((await POST(post({ packageId: ready.packageId, apply: true }))).status).toBe(403);
      expect(startWorkshopWikiGeneration).not.toHaveBeenCalled();
    },
  );

  it('rejects cross-origin browser requests before reading the actor', async () => {
    const request = post({ packageId: ready.packageId, apply: true });
    request.headers.delete('authorization');
    request.headers.set('origin', 'https://other.example');
    expect((await POST(request)).status).toBe(404);
    expect(readActor).not.toHaveBeenCalled();
  });

  it('hides generation when Workshop is disabled', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    expect((await POST(post({ packageId: ready.packageId, apply: true }))).status).toBe(404);
    expect(startWorkshopWikiGeneration).not.toHaveBeenCalled();
  });
});
