import { describe, expect, it, vi } from 'vitest';

import type { WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiAgentSettingsViewCodec } from '@daoyuan/wiki-authoring/agent/settings';
import { wikiGenerationResponseSchema } from '@daoyuan/workshop-governance/administration/domain';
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
    start: vi.fn(async (): Promise<WikiGenerationStart> => ready),
    readSettingsView: vi.fn(async () => ({ status: 'unconfigured' as const })),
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
  it('starts the run of a package as the request\'s actor and returns its lanes', async () => {
    const subject = handlers();
    const response = await subject.http.start(post({ packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(wikiGenerationResponseSchema.parse(await response.json()).data).toEqual(ready);
    expect(subject.start).toHaveBeenCalledWith({
      packageId: 'dlc:daoyuan.example', entryIds: [ENTRY], apply: true,
      origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null },
    });
  });

  it('reports why no run can start', async () => {
    const subject = handlers({
      start: async () => ({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] }),
    });
    const response = await subject.http.start(post({ packageId: 'dlc:daoyuan.example', apply: false }));
    expect(response.status).toBe(200);
    expect(wikiGenerationResponseSchema.parse(await response.json()).data)
      .toEqual({ status: 'unavailable', reason: 'settings_invalid', problems: ['agent.model'] });
  });

  it('answers 404 for an unknown package', async () => {
    const subject = handlers({ start: async () => ({ status: 'not_found' }) });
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
    expect(subject.start).not.toHaveBeenCalled();
  });

  it('starts nothing without access, an actor profile, a same-origin request or the zone', async () => {
    const denied = handlers({
      requireAccess: async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'denied');
      },
    });
    expect((await denied.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(403);
    expect(denied.start).not.toHaveBeenCalled();

    const anonymous = handlers({ readActorProfileId: async () => null });
    expect((await anonymous.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(403);

    const crossOrigin = handlers({ evaluateMutationRequest: () => ({ ok: false, reason: 'ORIGIN_MISMATCH' } as never) });
    expect((await crossOrigin.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(404);
    expect(crossOrigin.requireAccess).not.toHaveBeenCalled();

    const closed = handlers({ environment: {} });
    expect((await closed.http.start(post({ packageId: 'dlc:daoyuan.example', apply: true }))).status).toBe(404);
  });
});

describe('WikiSummaryAgent settings view', () => {
  const get = (url = 'https://daoyuan.example/workshop/api/admin/wiki/agent-settings') => new Request(url);

  it('returns the settings view without storing it', async () => {
    const view = {
      status: 'configured' as const,
      provider: {
        id: 'direct', access: 'anthropic' as const, baseUrl: null, apiKeySecret: 'WIKI_AGENT_KEY_DIRECT',
        keyConfigured: true, gateway: null,
      },
      model: 'writer',
      modelId: 'anthropic:direct/writer@default',
      effort: null,
      maxSteps: 200,
      promptTimeoutMinutes: 25,
      sdkRevision: SDK_REVISION,
    };
    const subject = handlers({ readSettingsView: async () => view });
    const response = await subject.http.getAgentSettings(get());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(wikiAgentSettingsViewCodec.decode(await response.json()).data).toEqual(view);
  });

  it('refuses a query and a request without access', async () => {
    const subject = handlers();
    expect((await subject.http.getAgentSettings(get('https://daoyuan.example/workshop/api/admin/wiki/agent-settings?x=1'))).status).toBe(400);
    const denied = handlers({
      requireAccess: async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'denied');
      },
    });
    expect((await denied.http.getAgentSettings(get())).status).toBe(403);
    expect(denied.readSettingsView).not.toHaveBeenCalled();
  });
});
