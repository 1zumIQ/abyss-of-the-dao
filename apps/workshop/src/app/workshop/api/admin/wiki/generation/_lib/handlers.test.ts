import { describe, expect, it, vi } from 'vitest';

import type { WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiGenerationResponseCodec } from '@daoyuan/workshop-administration/domain';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import {
  createWikiGenerationHttpHandlers,
  type WikiGenerationHandlerDependencies,
} from './handlers';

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

function handlers(overrides: Partial<WikiGenerationHandlerDependencies> = {}) {
  const dependencies = {
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    evaluateMutationRequest: vi.fn(() => ({ ok: true as const })),
    requireAccess: vi.fn(async () => undefined),
    readActorProfileId: vi.fn(async () => ACTOR),
    startGeneration: vi.fn(async (): Promise<WikiGenerationStart> => ready),
    runGenerationOperation: async () => { throw new Error('Unexpected generation operation'); },
    ...overrides,
  } satisfies WikiGenerationHandlerDependencies;
  return { ...dependencies, http: createWikiGenerationHttpHandlers(dependencies) };
}

function post(data: unknown, url = 'https://daoyuan.example/workshop/api/admin/wiki/generation') {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

describe('Wiki generation start', () => {
  it('replays the client operation with the recorded dispatch outcome', async () => {
    const data = { packageId: ready.packageId, apply: true, rewrite: true };
    const key = '018f0000-0000-7000-8000-00000000000c';
    const subject = handlers({
      runGenerationOperation: async (identity, read) => {
        expect(identity).toEqual({ id: key, actorProfileId: ACTOR, command: 'generate', input: data });
        return read(wikiGenerationResponseCodec.encode(ready), new Set([ready.runs[0]!.lanes[0]!.workflowRunId!]));
      },
    });
    const request = post(data);
    request.headers.set('Idempotency-Key', key);
    const response = await subject.http.start(request);
    expect(wikiGenerationResponseCodec.decode(await response.json()).data).toMatchObject({
      runs: [{ runId: ready.runs[0]!.runId, lanes: [
        { workflowRunId: null }, { workflowRunId: ready.runs[0]!.lanes[1]!.workflowRunId },
      ] }],
    });
    expect(subject.startGeneration).not.toHaveBeenCalled();
  });

  it('starts the run of a package as the request\'s actor and returns its lanes', async () => {
    const subject = handlers();
    const response = await subject.http.start(post({ packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(wikiGenerationResponseCodec.decode(await response.json()).data).toEqual(ready);
    expect(subject.startGeneration).toHaveBeenCalledWith({
      packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true,
      origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null },
    });
  });

  it('reports why no run can start', async () => {
    const subject = handlers({
      startGeneration: async () => ({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] }),
    });
    const response = await subject.http.start(post({ packageId: 'dlc:daoyuan.example', apply: false }));
    expect(response.status).toBe(200);
    expect(wikiGenerationResponseCodec.decode(await response.json()).data)
      .toEqual({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] });
  });

  it('answers 404 for an unknown package', async () => {
    const subject = handlers({ startGeneration: async () => ({ status: 'not_found' }) });
    expect((await subject.http.start(post({ packageId: 'dlc:daoyuan.none', apply: true }))).status).toBe(404);
  });

  it.each([
    ['an unknown field', { packageId: 'dlc:daoyuan.example', apply: true, force: true }],
    ['no apply', { packageId: 'dlc:daoyuan.example' }],
    ['an empty entry list', { packageId: 'dlc:daoyuan.example', apply: true, entryIds: [] }],
    ['an entry that is not a UUID', { packageId: 'dlc:daoyuan.example', apply: true, entryIds: ['entry_1'] }],
    ['an invalid package ID', { packageId: 'example', apply: true }],
  ])('refuses %s before starting anything', async (_case, data) => {
    const subject = handlers();
    expect((await subject.http.start(post(data))).status).toBe(400);
    expect(subject.startGeneration).not.toHaveBeenCalled();
  });

  it('starts nothing without access, an actor profile, a same-origin request or the zone', async () => {
    const denied = handlers({
      requireAccess: async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'denied');
      },
    });
    expect((await denied.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(403);
    expect(denied.startGeneration).not.toHaveBeenCalled();

    const anonymous = handlers({ readActorProfileId: async () => null });
    expect((await anonymous.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(403);

    const crossOrigin = handlers({ evaluateMutationRequest: () => ({ ok: false, reason: 'ORIGIN_MISMATCH' } as never) });
    expect((await crossOrigin.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(404);
    expect(crossOrigin.requireAccess).not.toHaveBeenCalled();

    const closed = handlers({ environment: {} });
    expect((await closed.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(404);
  });
});
