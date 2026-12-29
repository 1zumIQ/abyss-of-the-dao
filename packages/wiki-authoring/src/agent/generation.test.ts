import { createHash } from 'node:crypto';

import { assert, describe, expect, it, vi } from 'vitest';

import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';
import { NO_AGENT_MODEL_USAGE } from '@daoyuan/agent-runtime/usage';
import {
  allocateWikiGenerationLanes,
  runWikiGenerationLane,
  startWikiGeneration,
  WikiGenerationInputError,
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationLaneRuntime,
  type WikiGenerationStartRuntime,
  type WikiGenerationStep,
  type WikiGenerationWorkflowInput,
} from '@daoyuan/wiki-authoring/agent/generation';
import type { WikiGroupAnswer } from '@daoyuan/wiki-authoring/agent/summary';
import type { WikiGenerationTargets } from '@daoyuan/wiki-authoring/server/generation-source';

import { wikiGenerationOperationId } from '../generation-operation-id';

const RUN = '019b1022-8a8e-7a86-96e8-3d458ac37f00';
const RELEASE = '019b1022-8a8e-7a86-96e8-3d458ac37f0a';
const REQUEST = '019b1022-8a8e-7a86-96e8-3d458ac37f0b';
const ACTOR = '019b1022-8a8e-7a86-96e8-3d458ac37f0c';
const SDK_REVISION = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const entryId = (number: number) => `019b1022-8a8e-7a86-96e8-${number.toString(16).padStart(12, '0')}`;
const A = entryId(1);
const B = entryId(2);
const C = entryId(3);

const settings: AgentSettings = {
  provider: { id: 'direct', access: 'anthropic', baseUrl: null, apiKeySecret: 'WIKI_AGENT_KEY_DIRECT', gateway: null },
  model: 'writer',
  effort: null,
  maxSteps: 200,
  promptTimeoutMinutes: 25,
  sdkRevision: SDK_REVISION,
};
const settingsRows = {
  agent: { provider: 'direct', model: 'writer', effort: null, max_steps: 200, prompt_timeout_minutes: 25, sdk_revision: SDK_REVISION },
  providers: [{ provider: 'direct', access: 'anthropic', base_url: null, api_key_secret: 'WIKI_AGENT_KEY_DIRECT', gateway: null }],
};

describe('allocateWikiGenerationLanes', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, index) => entryId(index + 1));

  it('splits a larger release in release order into even groups of at most 64, one lane per group up to four', () => {
    const sizes = (count: number) => allocateWikiGenerationLanes(ids(count)).map((groups) => groups.map((group) => group.length));
    expect(sizes(65)).toEqual([[33], [32]]);
  });
});

describe('the generation Workflow input', () => {
  it('decodes the v1 input of a queued lane and rejects another shape', () => {
    // Literal v1 bytes: a queued instance keeps its input across a deployment.
    const frozen = `{"schemaVersion":1,"data":{"runId":"${RUN}","lane":1,"packageId":"dlc:daoyuan.pack","releaseId":"${RELEASE}","version":"1.2.0","actorProfileId":null,"groups":[["${A}","${B}"]]}}`;
    expect(wikiGenerationWorkflowInputCodec.safeDecodeJson(frozen)).toMatchObject({
      success: true,
      // An input queued before rewrites existed reads as no rewrite.
      data: { data: { runId: RUN, lane: 1, actorProfileId: null, groups: [[A, B]], rewrite: false } },
    });
    expect(wikiGenerationWorkflowInputCodec.safeDecodeJson(frozen.replace('"lane":1', '"lane":4')).success).toBe(false);
    expect(wikiGenerationWorkflowInputCodec.safeDecodeJson(frozen.replace(`[["${A}","${B}"]]`, '[[]]')).success).toBe(false);
    expect(wikiGenerationWorkflowInputCodec.safeDecodeJson(frozen.replace('"schemaVersion":1', '"schemaVersion":3')).success).toBe(false);
    // V1 keeps its shipped bound of twelve entries per group.
    const thirteen = Array.from({ length: 13 }, (_, index) => `"${entryId(index + 1)}"`).join(',');
    expect(wikiGenerationWorkflowInputCodec.safeDecodeJson(frozen.replace(`[["${A}","${B}"]]`, `[[${thirteen}]]`)).success).toBe(false);
  });

  it('writes v1 while it round-trips and v2 for a group of up to 64 entries', () => {
    const input = {
      runId: RUN, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId: RELEASE, version: '1.2.0', actorProfileId: null, rewrite: false,
    };
    const group = (count: number) => Array.from({ length: count }, (_, index) => entryId(index + 1));
    expect(wikiGenerationWorkflowInputCodec.encode({ ...input, groups: [group(12)] }).schemaVersion).toBe(1);
    const large = wikiGenerationWorkflowInputCodec.encode({ ...input, groups: [group(64)] });
    expect(large).toEqual({ schemaVersion: 2, data: { ...input, groups: [group(64)] } });
    expect(wikiGenerationWorkflowInputCodec.decodeJson(JSON.stringify(large)).data.groups[0]).toHaveLength(64);
    expect(() => wikiGenerationWorkflowInputCodec.encode({ ...input, groups: [group(65)] })).toThrow();
  });
});

describe('startWikiGeneration', () => {
  const targets: WikiGenerationTargets = {
    packageId: 'dlc:daoyuan.pack',
    withdrawn: false,
    releases: [{
      releaseId: RELEASE,
      version: '1.2.0',
      fallback: false,
      entries: [
        { entryId: A, refusal: null, headFromRelease: false, inProgress: false },
        { entryId: B, refusal: 'human', headFromRelease: false, inProgress: false },
        { entryId: C, refusal: null, headFromRelease: false, inProgress: false },
      ],
    }],
  };
  function runtime(overrides: Partial<WikiGenerationStartRuntime> = {}) {
    const mocks = {
      enabled: async () => true,
      readSettings: async () => settingsRows,
      credentialAvailable: async () => true,
      readSdkManifest: async () => ({ contract: 2, network: { allow: [] }, revision: SDK_REVISION, trusted: [] }),
      readTargets: async () => targets,
      newRunId: vi.fn(() => RUN),
      recordRun: vi.fn<WikiGenerationStartRuntime['recordRun']>(async () => ({ status: 'recorded' })),
      failLane: vi.fn<WikiGenerationStartRuntime['failLane']>(async () => undefined),
      startLane: vi.fn(async (input: WikiGenerationWorkflowInput) => `run-${input.lane}`),
      reportStartFailure: vi.fn<WikiGenerationStartRuntime['reportStartFailure']>(),
    } satisfies WikiGenerationStartRuntime;
    return {
      ...mocks,
      ...overrides,
      startLane: mocks.startLane,
      newRunId: mocks.newRunId,
      recordRun: mocks.recordRun,
      failLane: mocks.failLane,
      reportStartFailure: mocks.reportStartFailure,
    };
  }
  const request = {
    packageId: 'dlc:daoyuan.pack',
    origin: { trigger: 'source_event', registryRequestId: REQUEST },
    apply: true,
  } as const;

  it('starts one lane for the entries the automatic rule would write, with the run\'s settings', async () => {
    const deps = runtime();
    expect(await startWikiGeneration(request, deps)).toEqual({
      status: 'ready',
      packageId: 'dlc:daoyuan.pack',
      model: 'anthropic:direct/writer@default',
      sdkRevision: SDK_REVISION,
      runs: [{
        release: { releaseId: RELEASE, version: '1.2.0' },
        fallback: false,
        entries: 2,
        kept: { human: 1, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 },
        runId: RUN,
        lanes: [{ lane: 0, groups: 1, entries: 2, workflowRunId: 'run-0' }],
      }],
    });
    expect(deps.startLane).toHaveBeenCalledWith({
      runId: RUN, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId: RELEASE, version: '1.2.0', actorProfileId: null, groups: [[A, C]],
      rewrite: false,
    }, settings);
    // The run is recorded, with what it skips and why, before its lane starts.
    expect(deps.recordRun).toHaveBeenCalledWith({
      runId: RUN,
      releaseId: RELEASE,
      origin: { trigger: 'source_event', registryRequestId: REQUEST },
      scope: 'release',
      rewrite: false,
      fallback: false,
      model: 'anthropic:direct/writer@default',
      sdkRevision: SDK_REVISION,
      lanes: [[A, C]],
      skipped: [{ entryId: B, reason: 'human' }],
    });
    expect(deps.recordRun.mock.invocationCallOrder[0]).toBeLessThan(deps.startLane.mock.invocationCallOrder[0]!);
  });

  it('plans proposals for human pages and same-release Agent pages on manual regeneration', async () => {
    const own: WikiGenerationTargets = {
      ...targets,
      releases: [{ ...targets.releases[0]!, entries: [
        { entryId: A, refusal: 'newer_source', headFromRelease: true, inProgress: false },
        { entryId: B, refusal: 'human', headFromRelease: true, inProgress: false },
        { entryId: C, refusal: 'newer_source', headFromRelease: false, inProgress: false },
      ] }],
    };
    const deps = runtime({ readTargets: async () => own });
    const manual = { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null } as const;
    const plain = await startWikiGeneration({ ...request, origin: manual, apply: false }, deps);
    expect(plain).toMatchObject({ runs: [{ entries: 0, kept: { newer_source: 2 } }] });

    await startWikiGeneration({ ...request, origin: manual, review: true }, deps);
    expect(deps.recordRun).toHaveBeenCalledWith(expect.objectContaining({
      origin: manual, rewrite: true, lanes: [[A, B]], skipped: [{ entryId: C, reason: 'newer_source' }],
    }));
    expect(deps.startLane).toHaveBeenCalledWith(expect.objectContaining({ actorProfileId: ACTOR, review: true }), settings);
  });

  it('skips entries whose content is unchanged before allocating lanes, unless asked to review', async () => {
    const unchanged = (entryIds: readonly string[]): WikiGenerationTargets => ({
      ...targets,
      releases: [{ ...targets.releases[0]!, entries: targets.releases[0]!.entries.map((entry) => (
        entryIds.includes(entry.entryId) ? { ...entry, refusal: 'unchanged_source' as const } : entry
      )) }],
    });
    // A metadata-only release: nothing is recorded or started.
    const quiet = runtime({ readTargets: async () => unchanged([A, C]) });
    expect(await startWikiGeneration(request, quiet)).toMatchObject({
      runs: [{ entries: 0, kept: { human: 1, unchanged_source: 2 }, runId: null, lanes: [] }],
    });
    expect(quiet.recordRun).not.toHaveBeenCalled();
    expect(quiet.startLane).not.toHaveBeenCalled();

    // A mixed release writes only the changed entry and records why it skips the rest.
    const mixed = runtime({ readTargets: async () => unchanged([A]) });
    await startWikiGeneration(request, mixed);
    expect(mixed.recordRun).toHaveBeenCalledWith(expect.objectContaining({
      lanes: [[C]], skipped: [{ entryId: A, reason: 'unchanged_source' }, { entryId: B, reason: 'human' }],
    }));

    // Review still proposes a summary for an unchanged entry.
    const review = runtime({ readTargets: async () => unchanged([A, C]) });
    await startWikiGeneration({
      ...request, origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null }, review: true,
    }, review);
    expect(review.recordRun).toHaveBeenCalledWith(expect.objectContaining({ lanes: [[A, B, C]], skipped: [] }));
  });

  // Three lanes: 12 entries per group, more than one group per lane.
  const wide: WikiGenerationTargets = {
    ...targets,
    releases: [{
      ...targets.releases[0]!,
      entries: Array.from({ length: 200 }, (_, index) => ({
        entryId: entryId(index + 1), refusal: null, headFromRelease: false, inProgress: false,
      })),
    }],
  };

  it('starts a lane again when its first start fails', async () => {
    const deps = runtime();
    deps.startLane.mockRejectedValueOnce(new Error('Agent unreachable'));
    expect(await startWikiGeneration(request, deps)).toMatchObject({
      runs: [{ runId: RUN, lanes: [{ lane: 0, workflowRunId: 'run-0' }] }],
    });
    expect(deps.failLane).not.toHaveBeenCalled();
  });

  it('asks for a lane at most three times and reports the last failure once', async () => {
    const deps = runtime();
    const failures = [new Error('first'), new Error('second'), new Error('third')];
    for (const failure of failures) deps.startLane.mockRejectedValueOnce(failure);

    await startWikiGeneration(request, deps);

    expect(deps.startLane).toHaveBeenCalledTimes(3);
    expect(deps.reportStartFailure).toHaveBeenCalledExactlyOnceWith(failures[2], { runId: RUN, lane: 0 });
  });

  it('fails only the lane that never starts, starts the rest and returns the recorded run', async () => {
    const deps = runtime({ readTargets: async () => wide });
    deps.startLane.mockImplementation(async (input) => {
      if (input.lane === 1) throw new Error('Agent unreachable');
      return `run-${input.lane}`;
    });
    const started = await startWikiGeneration(request, deps);
    expect(started).toMatchObject({ status: 'ready', runs: [{ runId: RUN }] });
    const lanes = started.status === 'ready' ? started.runs[0]!.lanes : [];
    expect(lanes.map(({ lane, workflowRunId }) => [lane, workflowRunId])).toEqual(
      lanes.map(({ lane }) => [lane, lane === 1 ? null : `run-${lane}`]),
    );
    expect(lanes.length).toBeGreaterThan(2);
    expect(deps.failLane).toHaveBeenCalledExactlyOnceWith({ runId: RUN, lane: 1, reason: 'not_started' });
  });

  it('still returns the run when a lane that never started cannot be failed', async () => {
    const deps = runtime();
    deps.startLane.mockRejectedValue(new Error('Agent unreachable'));
    deps.failLane.mockRejectedValueOnce(new Error('database unavailable'));
    expect(await startWikiGeneration(request, deps)).toMatchObject({
      runs: [{ runId: RUN, lanes: [{ lane: 0, workflowRunId: null }] }],
    });
    expect(deps.reportStartFailure).toHaveBeenCalledTimes(2);
  });

  it('leaves an entry another run is writing and writes the rest', async () => {
    const busy: WikiGenerationTargets = {
      ...targets,
      releases: [{ ...targets.releases[0]!, entries: targets.releases[0]!.entries.map((entry) => (
        entry.entryId === A ? { ...entry, inProgress: true } : entry
      )) }],
    };
    const deps = runtime({ readTargets: async () => busy });
    expect(await startWikiGeneration(request, deps)).toMatchObject({
      runs: [{ entries: 1, kept: { human: 1, in_progress: 1 }, runId: RUN }],
    });
    expect(deps.recordRun).toHaveBeenCalledWith(expect.objectContaining({
      lanes: [[C]], skipped: [{ entryId: A, reason: 'in_progress' }, { entryId: B, reason: 'human' }],
    }));
  });

  it('plans again without the entries a concurrent start claimed first', async () => {
    const deps = runtime();
    deps.recordRun.mockResolvedValueOnce({ status: 'busy', entryIds: [C] });
    expect(await startWikiGeneration(request, deps)).toMatchObject({
      runs: [{ entries: 1, kept: { in_progress: 1 }, runId: RUN, lanes: [{ entries: 1 }] }],
    });
    expect(deps.recordRun).toHaveBeenLastCalledWith(expect.objectContaining({
      runId: RUN, lanes: [[A]], skipped: [{ entryId: B, reason: 'human' }, { entryId: C, reason: 'in_progress' }],
    }));
    expect(deps.startLane).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ groups: [[A]] }), settings);
  });

  it('records and starts nothing when a concurrent start claimed every entry', async () => {
    const deps = runtime();
    deps.recordRun.mockResolvedValueOnce({ status: 'busy', entryIds: [A, C] });
    expect(await startWikiGeneration(request, deps)).toMatchObject({
      runs: [{ entries: 0, kept: { in_progress: 2 }, runId: null, lanes: [] }],
    });
    expect(deps.recordRun).toHaveBeenCalledOnce();
    expect(deps.startLane).not.toHaveBeenCalled();
  });

  it('only plans without apply, and narrows to the entries asked for', async () => {
    const deps = runtime();
    expect(await startWikiGeneration({ ...request, apply: false, entryIds: [C, B] }, deps)).toMatchObject({
      status: 'ready',
      runs: [{ entries: 1, kept: { human: 1 }, runId: null, lanes: [{ lane: 0, entries: 1, workflowRunId: null }] }],
    });
    expect(deps.startLane).not.toHaveBeenCalled();
    expect(deps.newRunId).not.toHaveBeenCalled();
  });

  it('starts a run of its own for each release a yank fallback writes from', async () => {
    const older = '018f0000-0000-7000-8000-0000000000f1';
    const runIds = ['018f0000-0000-7000-8000-0000000000a1', '018f0000-0000-7000-8000-0000000000a2'];
    const deps = runtime({
      readTargets: async () => ({
        ...targets,
        releases: [
          ...targets.releases,
          { releaseId: older, version: '1.1.0', fallback: true, entries: [{ entryId: B, refusal: null, headFromRelease: false, inProgress: false }] },
        ],
      }),
    });
    deps.newRunId.mockImplementation(() => runIds.shift()!);
    const started = await startWikiGeneration(request, deps);
    expect(started).toMatchObject({
      runs: [
        { release: { version: '1.2.0' }, fallback: false, entries: 2, runId: '018f0000-0000-7000-8000-0000000000a1' },
        { release: { releaseId: older, version: '1.1.0' }, fallback: true, entries: 1, runId: '018f0000-0000-7000-8000-0000000000a2' },
      ],
    });
    expect(deps.startLane).toHaveBeenLastCalledWith(
      expect.objectContaining({ runId: '018f0000-0000-7000-8000-0000000000a2', releaseId: older, version: '1.1.0', groups: [[B]] }),
      settings,
    );
  });

  it('starts nothing for a withdrawn package or one without a release', async () => {
    for (const found of [{ ...targets, withdrawn: true }, { ...targets, releases: [] }]) {
      const deps = runtime({ readTargets: async () => found });
      expect(await startWikiGeneration(request, deps)).toMatchObject({ status: 'ready', runs: [] });
      expect(deps.startLane).not.toHaveBeenCalled();
    }
    expect(await startWikiGeneration(request, runtime({ readTargets: async () => null }))).toEqual({ status: 'not_found' });
  });

  it('admits automatic refreshes when the settings store is unreachable', async () => {
    const deps = runtime({ readSettings: async () => { throw new Error('settings offline'); } });
    const result = await startWikiGeneration(request, deps);
    expect(result).toMatchObject({ status: 'ready', model: null, sdkRevision: null, runs: [{ runId: RUN }] });
    expect(deps.startLane).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ groups: [[A, C]] }), null);
  });

  it.each<[string, Partial<WikiGenerationStartRuntime>, string]>([
    ['the flag is off', { enabled: async () => false }, 'disabled'],
    ['no settings exist', { readSettings: async () => ({ agent: null, providers: [] }) }, 'unconfigured'],
    ['the settings are invalid', { readSettings: async () => ({ ...settingsRows, providers: [] }) }, 'settings_invalid'],
    ['the provider has no key', { credentialAvailable: async () => false }, 'credential_missing'],
    ['the SDK commit is not published', { readSdkManifest: async () => null }, 'sdk_unavailable'],
  ])('rejects a proposal run while %s', async (_case, overrides, reason) => {
    const deps = runtime(overrides);
    const review = { ...request, review: true, origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null } } as const;
    expect(await startWikiGeneration(review, deps)).toMatchObject({ status: 'unavailable', reason });
    expect(deps.startLane).not.toHaveBeenCalled();
  });
});

describe('runWikiGenerationLane', () => {
  const release = {
    package: { id: 'dlc:daoyuan.pack', version: '1.2.0', displayName: '青云录' },
    summary: '东洲故事',
    tags: [],
    readme: null,
    dependencies: { 'daoyuan.core': '^5.4.0' },
    ordering: { worldbookOrder: [`entry_${A}`, `entry_${B}`, `entry_${C}`] },
    entries: Object.fromEntries([[A, 'character', '李青'], [B, 'worldbook', '青云宗'], [C, 'worldbook', '灵石']].map(
      ([id, type, displayName]) => [`entry_${id}`, { type, content: { displayName, worldbook: {
        keys: [], content: id === A ? '  # 李青\r\n<%= getvar("realm") %>\r\n' : `${displayName}原文`,
      }, images: [] } }],
    )),
  } as unknown as ReleaseDocument;
  const image = {
    url: 'https://content.example/a.webp', width: 640, height: 480, blurDataURL: 'data:image/webp;base64,AA==',
    og: { url: 'https://content.example/a.jpg', width: 512, height: 384 }, theme: 'Portrait', tags: [],
  };

  function document(id: string, overrides: Partial<WikiGroupAnswer['entries'][number]> = {}): WikiGroupAnswer['entries'][number] {
    return {
      entryId: id,
      kind: id === A ? 'character' : 'lore',
      title: `条目${id.slice(-1)}`,
      aliases: [],
      keywords: [],
      summary: '摘要',
      ...(id === A ? { facets: { realm: '金丹' }, extras: { 剑意: '三重' } } : { category: '势力' }),
      citations: [],
      ...overrides,
    };
  }

  function failure(name: string, message = name): Error {
    return Object.assign(new Error(message), { name });
  }

  const referenceIndex = { versions: [{ version: 'v54', coreVersions: ['5.4.0'], characters: [42], lore: [] }] };

  function lane(prompts: (WikiGroupAnswer | Error)[], options: {
    groups?: string[][];
    review?: true;
    checkpoints?: Readonly<Record<string, unknown>>;
    overrides?: Partial<WikiGenerationLaneRuntime>;
  } = {}) {
    const messages: string[] = [];
    const committed = new Set<string>();
    const proposals = new Map<string, string>();
    const queue = [...prompts];
    const mocks = {
      readSettings: async () => settings,
      credentialAvailable: async () => true,
      loadRelease: async () => release,
      readReferenceIndex: async () => referenceIndex,
      prepareImages: async (_release: unknown, entryIds: readonly string[]) => ({
        document: release, pending: 0, created: 0, images: entryIds.includes(A) ? { [A]: [image] } : {},
      }),
      admitWriting: vi.fn<WikiGenerationLaneRuntime['admitWriting']>(async () => true),
      prepareAgent: vi.fn<WikiGenerationLaneRuntime['prepareAgent']>(async () => true),
      beginGroup: vi.fn(async () => undefined),
      readConversationBudget: vi.fn<WikiGenerationLaneRuntime['readConversationBudget']>(async () => (
        { modelSteps: 400, spentSteps: 12, tokens: 16_000_000, spentTokens: 600_000, requestTokens: 60_000 }
      )),
      narrowGroup: vi.fn<WikiGenerationLaneRuntime['narrowGroup']>(async () => undefined),
      clearTurn: vi.fn(async () => undefined),
      readCommitted: async (ids: readonly string[]) => ids.filter((id) => committed.has(id)),
      readProposed: async (_runId: string, ids: readonly string[]) => ids.filter((id) => proposals.has(id)),
      propose: async ({ entryId: id, content }: Parameters<WikiGenerationLaneRuntime['propose']>[0]) => {
        if (!proposals.has(id)) proposals.set(id, content.summary);
        return true;
      },
      refreshImages: vi.fn<WikiGenerationLaneRuntime['refreshImages']>(async () => new Map()),
      select: vi.fn<WikiGenerationLaneRuntime['select']>(async ({ runId, entryId }) => {
        const operationId = wikiGenerationOperationId(runId, entryId);
        committed.add(operationId);
        return { status: 'selected', revision: { revisionId: operationId } };
      }),
      startPublication: vi.fn(async () => undefined),
      claimUsage: async () => NO_AGENT_MODEL_USAGE,
      observeInterruption: vi.fn<WikiGenerationLaneRuntime['observeInterruption']>(),
      settle: vi.fn<WikiGenerationLaneRuntime['settle']>(async () => undefined),
      failPending: vi.fn<WikiGenerationLaneRuntime['failPending']>(async () => undefined),
      release: vi.fn(async () => undefined),
      reportWarning: vi.fn<WikiGenerationLaneRuntime['reportWarning']>(),
      now: () => 1_000,
    } satisfies WikiGenerationLaneRuntime;
    const runtime: WikiGenerationLaneRuntime = { ...mocks, ...options.overrides };
    const sleeps: string[] = [];
    const timeouts: string[] = [];
    const step: WikiGenerationStep = {
      executionId: 'wiki-test',
      async sleep(name) {
        sleeps.push(name);
      },
      async do<T>(name: string, _policy: Parameters<WikiGenerationStep['do']>[1], callback: () => Promise<T>) {
        if (options.checkpoints && Object.hasOwn(options.checkpoints, name)) {
          const recorded = options.checkpoints[name];
          if (recorded instanceof Error) throw recorded;
          return recorded as T;
        }
        return callback();
      },
      async prompt(name, { output, prompt, timeout }) {
        messages.push(prompt);
        timeouts.push(timeout);
        const next = queue.shift();
        if (next === undefined) throw new Error(`No answer scripted for ${name}`);
        if (next instanceof Error) throw next;
        return output.parse(next);
      },
    };
    const payload = wikiGenerationWorkflowInputCodec.encode({
      runId: RUN, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId: RELEASE, version: '1.2.0', actorProfileId: null,
      groups: options.groups ?? [[A, B]], rewrite: false,
      ...(options.review ? { review: true } : {}),
    });
    return { run: () => runWikiGenerationLane(payload, step, runtime), runtime: mocks, messages, proposals, sleeps, timeouts };
  }

  // What the Agent reads of an entry of the release fixture, hashed by an independent canonical form.
  const materialOf = (id: string) => {
    const entry = release.entries[`entry_${id}` as keyof typeof release.entries] as unknown as {
      type: string; content: { displayName: string; worldbook: { keys: string[]; content: string } };
    };
    const kind = entry.type === 'character' ? 'character' : 'lore';
    return createHash('sha256').update(JSON.stringify({
      keys: entry.content.worldbook.keys, kind, name: entry.content.displayName, text: entry.content.worldbook.content,
    })).digest('hex');
  };

  it('records what the Agent read of each entry with the document it selects', async () => {
    const { run, runtime } = lane([{ entries: [document(A), document(B)] }]);
    await run();
    expect(runtime.select).toHaveBeenCalledWith(expect.objectContaining({ entryId: A, sourceMaterialHash: materialOf(A) }));
    expect(runtime.select).toHaveBeenCalledWith(expect.objectContaining({ entryId: B, sourceMaterialHash: materialOf(B) }));
  });

  const refreshAll: WikiGenerationLaneRuntime['refreshImages'] = async ({ runId, entries }) => new Map(entries.map(
    ({ entryId }) => [entryId, { status: 'selected', revision: { revisionId: wikiGenerationOperationId(runId, entryId) } }],
  ));
  const refreshFirst: WikiGenerationLaneRuntime['refreshImages'] = (batch) => (
    refreshAll({ ...batch, entries: batch.entries.filter(({ entryId }) => entryId === A) })
  );

  it('checks all heads together and sends only entries without an image refresh to a conversation', async () => {
    const refreshImages = vi.fn(refreshFirst);
    const { run, runtime } = lane([{ entries: [document(B)] }], { overrides: { refreshImages } });
    expect(await run()).toMatchObject({
      entries: [
        { entryId: A, status: 'selected', revisionId: wikiGenerationOperationId(RUN, A) },
        { entryId: B, status: 'selected' },
      ],
    });
    expect(refreshImages).toHaveBeenCalledExactlyOnceWith({
      runId: RUN,
      releaseId: RELEASE,
      entries: [
        { entryId: A, sourceMaterialHash: materialOf(A), images: [image] },
        { entryId: B, sourceMaterialHash: materialOf(B), images: [] },
      ],
    });
    // Only the entry that needs writing goes to the Agent.
    expect(runtime.beginGroup).toHaveBeenCalledExactlyOnceWith([B]);
    expect(runtime.select).not.toHaveBeenCalledWith(expect.objectContaining({ entryId: A }));
  });

  it('publishes an all-image refresh without reading or preparing the Agent', async () => {
    const { run, runtime } = lane([], {
      overrides: {
        readSettings: async () => { throw new Error('Agent offline'); },
        refreshImages: refreshAll,
      },
    });
    expect(await run()).toMatchObject({
      status: 'completed', entries: [{ entryId: A }, { entryId: B }], model: null, usage: { modelSteps: 0 },
    });
    expect(runtime.prepareAgent).not.toHaveBeenCalled();
    expect(runtime.beginGroup).not.toHaveBeenCalled();
    expect(runtime.startPublication).toHaveBeenCalledOnce();
  });

  it('bounds refresh and settlement work for a 112-entry lane and publishes once', async () => {
    const ids = Array.from({ length: 112 }, (_, i) => entryId(i + 1));
    const refreshImages = vi.fn(refreshAll);
    const prepareImages = async () => ({
      pending: 0, created: 0, images: {},
      document: { entries: Object.fromEntries(ids.map((id) => [`entry_${id}`, release.entries[`entry_${B}`]!])) },
    });
    const { run, runtime } = lane([], {
      groups: [ids.slice(0, 56), ids.slice(56)],
      overrides: { prepareImages, refreshImages, loadRelease: async () => { throw new Error('Unexpected second read'); } },
    });
    await run();
    const batches = refreshImages.mock.calls.map(([{ entries }]) => entries.map(({ entryId }) => entryId));
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat()).toEqual(ids);
    expect(runtime.settle.mock.calls.map(([, entries]) => entries.map(({ entryId }) => entryId))).toEqual(batches);
    expect(runtime.startPublication).toHaveBeenCalledOnce();
  });

  const batchedImages = {
    pending: 0, created: 0, images: {}, startedAt: 100,
    refreshBatches: [[A, B], [C]].map((ids) => ids.map((id) => ({ entryId: id, sourceMaterialHash: materialOf(id) }))),
  };

  it('keeps the selected and superseded outcomes if a later batch times out', async () => {
    const timeout = failure('WorkflowTimeoutError');
    const revisionId = wikiGenerationOperationId(RUN, A);
    const { run, runtime } = lane([], {
      groups: [[A, B, C]],
      checkpoints: { 'prepare images 1': batchedImages },
      overrides: {
        refreshImages: async ({ entries }) => {
          if (entries.some(({ entryId }) => entryId === C)) throw timeout;
          return new Map([
            [A, { status: 'selected', revision: { revisionId } }],
            [B, { status: 'superseded', reason: 'human' }],
          ] as const);
        },
      },
    });
    await expect(run()).rejects.toBe(timeout);
    const settled = [
      { entryId: A, status: 'selected', revisionId },
      { entryId: B, status: 'superseded', reason: 'human' },
    ];
    expect(runtime.settle).toHaveBeenCalledExactlyOnceWith(RUN, settled);
    expect(runtime.observeInterruption).toHaveBeenCalledWith(expect.objectContaining({ reason: 'image_refresh_timeout', entries: settled }));
    expect(runtime.startPublication).toHaveBeenCalledOnce();
  });

  it('resumes after a completed batch with the checkpointed batch membership', async () => {
    const refreshImages = vi.fn(refreshAll);
    const { run, runtime } = lane([], {
      groups: [[A, B, C]],
      checkpoints: {
        'prepare images 1': batchedImages,
        'refresh images 1: record': null,
        'refresh images 1': [
          { entryId: A, status: 'superseded', reason: 'newer_source' },
          { entryId: B, status: 'superseded', reason: 'newer_source' },
        ],
      },
      overrides: { refreshImages },
    });
    expect(await run()).toMatchObject({ entries: [
      { entryId: A, status: 'superseded' },
      { entryId: B, status: 'superseded' },
      { entryId: C, status: 'selected' },
    ] });
    expect(runtime.settle).toHaveBeenCalledExactlyOnceWith(RUN, [expect.objectContaining({ entryId: C })]);
    expect(refreshImages).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      entries: [expect.objectContaining({ entryId: C })],
    }));
  });

  it('replays a pre-batch lane without reading its source or refreshing a second time', async () => {
    const { run, runtime } = lane([], {
      groups: [[A]],
      checkpoints: {
        'prepare images 1': { pending: 0, created: 0, images: {} },
        'refresh images': [{ entryId: A, status: 'superseded', reason: 'newer_source' }],
      },
      overrides: { loadRelease: async () => null },
    });
    expect(await run()).toMatchObject({ entries: [{ entryId: A, status: 'superseded' }] });
    expect(runtime.refreshImages).not.toHaveBeenCalled();
  });

  it('publishes the refreshed entries of a mixed lane even when the writer has no credential', async () => {
    const { run, runtime } = lane([], {
      overrides: {
        credentialAvailable: async () => false,
        refreshImages: refreshFirst,
      },
    });
    expect(await run()).toMatchObject({ status: 'unavailable', reason: 'credential_missing', refreshed: 1 });
    expect(runtime.settle).toHaveBeenCalledExactlyOnceWith(RUN, [
      { entryId: A, status: 'selected', revisionId: wikiGenerationOperationId(RUN, A) },
    ]);
    expect(runtime.startPublication).toHaveBeenCalledOnce();
    expect(runtime.failPending).toHaveBeenCalledExactlyOnceWith({ runId: RUN, lane: 0, reason: 'credential_missing' });
  });

  it('measures each draft against the remaining targets in its own group and round', async ({ onTestFinished }) => {
    const records: unknown[] = [];
    const log = vi.spyOn(console, 'info').mockImplementation((line: string) => { records.push(JSON.parse(line)); });
    onTestFinished(() => log.mockRestore());
    const { run } = lane([
      { entries: [document(A)] }, { entries: [document(B)] }, { entries: [document(C)] },
    ], { groups: [[A, B], [C]] });
    await run();
    expect(records).toEqual([
      { event: 'agent.answer', executionId: 'wiki-test', stepName: 'group 1: write', round: 1,
        verdict: 'returned', measurements: { targets: 2, passed: 1 } },
      { event: 'agent.answer', executionId: 'wiki-test', stepName: 'group 1: write round 2', round: 2,
        verdict: 'accepted', measurements: { targets: 1, passed: 1 } },
      { event: 'agent.answer', executionId: 'wiki-test', stepName: 'group 2: write', round: 1,
        verdict: 'accepted', measurements: { targets: 1, passed: 1 } },
    ]);
  });

  it('keeps an accepted proposal during correction and starts no publication', async () => {
    const { run, runtime, proposals } = lane([
      { entries: [document(A), document(B, { category: undefined })] },
      { entries: [document(A, { summary: '' }), document(B)] },
    ], { review: true });
    expect(await run()).toMatchObject({ entries: [{ entryId: A, status: 'proposed' }, { entryId: B, status: 'proposed' }] });
    expect([...proposals]).toEqual([[A, '摘要'], [B, '摘要']]);
    expect(runtime.refreshImages).not.toHaveBeenCalled();
    expect(runtime.select).not.toHaveBeenCalled();
    expect(runtime.startPublication).not.toHaveBeenCalled();
  });

  it('publishes the revisions an interrupted answer gate already wrote when its SDK is offline', async () => {
    let sdkAvailable = true;
    const { run, runtime } = lane([{ entries: [document(A)] }], {
      groups: [[A]],
      checkpoints: { 'prepare images 1': { pending: 0, created: 0, images: {} }, 'refresh images': [] },
      overrides: {
        readReferenceIndex: async () => sdkAvailable ? referenceIndex : null,
        beginGroup: async () => { sdkAvailable = false; },
        readCommitted: async () => ['66283b10-3b28-853c-aad9-11d68594fb34'],
      },
    });
    expect(await run()).toMatchObject({
      entries: [{ entryId: A, status: 'selected', revisionId: '66283b10-3b28-853c-aad9-11d68594fb34' }],
    });
    expect(runtime.select).not.toHaveBeenCalled();
    expect(runtime.startPublication).toHaveBeenCalledOnce();
  });

  it('prepares the Agent, publishes the selected documents with their release bodies, and releases', async () => {
    const { run, runtime } = lane([{ entries: [document(A), document(B)] }], {
      checkpoints: { 'read usage': { usage: { inputTokens: 1_000, outputTokens: 200, modelSteps: 9 }, finishedAt: 1_000 } },
    });
    const result = await run();
    expect(result).toMatchObject({
      status: 'completed',
      model: 'anthropic:direct/writer@default',
      sdkRevision: SDK_REVISION,
      entries: [
        { entryId: A, status: 'selected', revisionId: wikiGenerationOperationId(RUN, A) },
        { entryId: B, status: 'selected', revisionId: wikiGenerationOperationId(RUN, B) },
      ],
      // Usage an earlier version recorded reads with the counters it lacked.
      usage: { inputTokens: 1_000, outputTokens: 200, modelSteps: 9, cacheReadTokens: 0, cacheWriteTokens: 0, peakInputTokens: 0 },
    });
    const { files, context } = runtime.prepareAgent.mock.calls[0]![0];
    expect(files.map(({ path }) => path)).toContain(`entries/${A}.md`);
    expect(context).toMatchObject({ referenceVersion: 'v54', entries: [{ entryId: A, kind: 'character', name: '李青' }, { entryId: B, kind: 'lore' }, { entryId: C }] });
    // Each group's outcomes are recorded as soon as the group ends.
    expect(runtime.settle).toHaveBeenCalledWith(RUN, [
      expect.objectContaining({ entryId: A, status: 'selected' }),
      expect.objectContaining({ entryId: B, status: 'selected' }),
    ]);
    expect(runtime.select).toHaveBeenCalledWith(expect.objectContaining({
      entryId: A, releaseId: RELEASE, images: [image], model: 'anthropic:direct/writer@default',
      writingRuleRevision: SDK_REVISION, actorProfileId: null, rewrite: false,
      content: expect.objectContaining({
        body: '  # 李青\r\n<%= getvar("realm") %>\r\n',
        summary: '摘要', facets: { realm: '金丹' }, extras: { 剑意: '三重' },
      }),
    }));
    expect(runtime.beginGroup).toHaveBeenCalledWith([A, B]);
    expect(runtime.startPublication).toHaveBeenCalledOnce();
    expect(runtime.startPublication).toHaveBeenCalledAfter(runtime.select);
    expect(runtime.release).toHaveBeenCalledOnce();
    expect(runtime.release).toHaveBeenCalledAfter(runtime.startPublication);
  });

  it('keeps the published result when usage and cleanup both fail', async () => {
    const usageError = new Error('Usage read failed');
    const releaseError = new Error('Agent release failed');
    const { run, runtime } = lane([{ entries: [document(A)] }], {
      groups: [[A]],
      overrides: {
        claimUsage: async () => { throw usageError; },
        release: async () => { throw releaseError; },
      },
    });
    await expect(run()).resolves.toMatchObject({
      status: 'completed', entries: [{ entryId: A, status: 'selected' }], usage: null,
    });
    expect(runtime.startPublication).toHaveBeenCalledOnce();
    expect(runtime.failPending).not.toHaveBeenCalled();
    expect(runtime.reportWarning).toHaveBeenCalledWith(usageError, 'model_usage');
    expect(runtime.reportWarning).toHaveBeenCalledWith(releaseError, 'release');
  });

  it('surfaces the original generation error when cleanup also fails', async () => {
    const storageError = new Error('Source storage unavailable');
    const { run, runtime } = lane([], {
      overrides: {
        refreshImages: async () => { throw storageError; },
        release: async () => { throw new Error('Agent release failed'); },
      },
    });
    await expect(run()).rejects.toBe(storageError);
    expect(runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason: 'image_refresh_failed' });
  });

  it.each<[keyof WikiGenerationLaneRuntime, Error, string]>([
    ['prepareImages', failure('WorkflowTimeoutError'), 'image_preparation_timeout'],
    ['refreshImages', new Error('WorkflowTimeoutError: Execution timed out after 120000ms'), 'image_refresh_timeout'],
    ['prepareAgent', failure('WorkflowTimeoutError'), 'agent_preparation_timeout'],
    ['beginGroup', new Error('Unexpected failure'), 'interrupted'],
  ])('keeps the original error and identifies where %s stopped the lane', async (operation, error, reason) => {
    const { run, runtime } = lane([], { overrides: { [operation]: async () => { throw error; } } });
    await expect(run()).rejects.toBe(error);
    expect(runtime.failPending).toHaveBeenCalledExactlyOnceWith({ runId: RUN, lane: 0, reason });
    expect(runtime.observeInterruption).toHaveBeenCalledWith(expect.objectContaining({ reason }));
    expect(runtime.release).toHaveBeenCalledOnce();
  });

  it.each([
    ['proposed', true],
    ['selected', undefined],
  ] as const)('counts only the committed %s outcome when the group record fails', async (status, review) => {
    const error = new Error('Settlement failed');
    const { run, runtime } = lane([{ entries: [document(A)] }, failure('ThinkPromptTimeoutError')], {
      review, overrides: { settle: async () => { throw error; } },
    });
    await expect(run()).rejects.toBe(error);
    expect(runtime.observeInterruption).toHaveBeenCalledWith(expect.objectContaining({
      entries: [expect.objectContaining({ entryId: A, status })],
    }));
  });

  it.each([
    ['admission_check_failed', new Error('Query failed')],
    ['admission_check_timeout', failure('WorkflowTimeoutError')],
  ] as const)('retains %s for the first query on Workflow replay', async (reason, cause) => {
    const { run, runtime } = lane([], { overrides: { admitWriting: async () => { throw cause; } } });
    const error = await run().catch((raised: unknown) => raised);
    expect(runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason });
    expect(runtime.prepareAgent).not.toHaveBeenCalled();
    assert(error instanceof Error);
    expect(error.cause).toBe(cause);
    const replay = lane([], { checkpoints: { 'prepare agent': new Error(error.message) } });
    await expect(replay.run()).rejects.toBeInstanceOf(Error);
    expect(replay.runtime.admitWriting).not.toHaveBeenCalled();
    expect(replay.runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason });
  });

  it('distinguishes a failed admission poll from Agent setup and a day spent waiting', async () => {
    const timeout = failure('WorkflowTimeoutError');
    const admitWriting = vi.fn<WikiGenerationLaneRuntime['admitWriting']>()
      .mockResolvedValueOnce(false).mockRejectedValueOnce(timeout);
    const { run, runtime } = lane([], { overrides: { admitWriting } });
    await expect(run()).rejects.toBe(timeout);
    expect(runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason: 'admission_check_timeout' });
    expect(runtime.prepareAgent).not.toHaveBeenCalled();
  });

  it('reports a lost interruption record as a warning and surfaces the generation error', async () => {
    const storageError = new Error('Source storage unavailable');
    const recordError = new Error('Lane record unavailable');
    const { run, runtime } = lane([], {
      overrides: {
        refreshImages: async () => { throw storageError; },
        failPending: async () => { throw recordError; },
      },
    });
    await expect(run()).rejects.toBe(storageError);
    expect(runtime.reportWarning).toHaveBeenCalledWith(recordError, 'record_interruption');
  });

  it('selects the accepted document at once and returns only the refused one to the Agent', async () => {
    const { run, runtime, messages } = lane([
      { entries: [document(A), document(B, { category: undefined })] },
      { entries: [document(A, { summary: '改写摘要' }), document(B)] },
    ]);
    expect((await run()).status === 'completed').toBe(true);
    expect(messages[1]).toContain(`${B} (青云宗): category:`);
    expect(messages[1]).not.toContain(A);
    expect(runtime.narrowGroup).toHaveBeenCalledExactlyOnceWith([B]);
    // A was selected in the first round; the second answer of it selects nothing.
    expect(runtime.select.mock.calls.map(([{ entryId: id, content }]) => [id, content.summary])).toEqual([[A, '摘要'], [B, '摘要']]);
  });

  describe('with a group of 64 entries', () => {
    const ids = Array.from({ length: 64 }, (_, index) => entryId(index + 1));
    const large = {
      ...release,
      ordering: { worldbookOrder: ids.map((id) => `entry_${id}`) },
      entries: Object.fromEntries(ids.map((id, index) => [`entry_${id}`, {
        type: index === 0 ? 'character' : 'worldbook',
        content: { displayName: `条目${index + 1}`, worldbook: { keys: [], content: `条目${index + 1}原文` }, images: [] },
      }])),
    } as unknown as ReleaseDocument;
    const answer = (entryIds: readonly string[]) => ({ entries: entryIds.map((id) => document(id)) });
    const overrides = {
      loadRelease: async () => large,
      prepareImages: async () => ({ document: large, pending: 0, created: 0, images: {} }),
    };

    it('writes the whole group in one conversation on one lane', async () => {
      const { run, runtime, messages } = lane([answer(ids)], { groups: [ids], overrides });
      const result = await run();
      expect(result).toMatchObject({ status: 'completed', lane: 0 });
      expect(result.status === 'completed' && result.entries.map(({ status }) => status)).toEqual(ids.map(() => 'selected'));
      expect(runtime.beginGroup).toHaveBeenCalledExactlyOnceWith(ids);
      expect(messages).toHaveLength(1);
      expect(runtime.startPublication).toHaveBeenCalledOnce();
    });

    it('keeps the accepted entries of a partial answer and asks only for the missing and refused ones', async () => {
      const missing = [ids[9]!, ids[40]!];
      const refused = ids[20]!;
      const first = answer(ids.filter((id) => !missing.includes(id)))
        .entries.map((entry) => (entry.entryId === refused ? { ...entry, category: undefined } : entry));
      const { run, runtime, messages } = lane([{ entries: first }, answer([...missing, refused])], { groups: [ids], overrides });
      const result = await run();
      expect(result.status === 'completed' && result.entries.every(({ status }) => status === 'selected')).toBe(true);
      const correction = messages[1]!;
      for (const id of [...missing, refused]) expect(correction).toContain(id);
      for (const id of ids.filter((id) => ![...missing, refused].includes(id))) expect(correction).not.toContain(id);
      expect(correction).toContain('these 3 entries only');
      expect(correction).toContain('2 of these entries have no document yet');
      expect(runtime.narrowGroup).toHaveBeenCalledExactlyOnceWith([ids[9], refused, ids[40]]);
      // Each entry is selected once: the accepted ones in the first round, the rest from the correction.
      expect(runtime.select).toHaveBeenCalledTimes(64);
      expect(new Set(runtime.select.mock.calls.map(([{ entryId: id }]) => id)).size).toBe(64);
    });

    it('reports the entries still unresolved once the corrections are used up', async () => {
      const missing = ids[63]!;
      const refused = ids[1]!;
      const partial = {
        entries: answer(ids.filter((id) => id !== missing)).entries
          .map((entry) => (entry.entryId === refused ? { ...entry, summary: '' } : entry)),
      };
      const stillWrong = { entries: [{ ...document(refused), summary: '' }] };
      const { run, messages } = lane([partial, stillWrong, stillWrong, stillWrong], { groups: [ids], overrides });
      const result = await run();
      // One answer and three corrections, each asking for the two entries alone.
      expect(messages).toHaveLength(4);
      expect(result.status === 'completed' && result.entries.filter(({ status }) => status !== 'selected')).toEqual([
        { entryId: refused, status: 'refused', problems: ['summary: a document has a summary'] },
        { entryId: missing, status: 'failed', reason: 'unanswered' },
      ]);
    });
  });

  it('keeps what was selected when the rest stays refused, and goes on to the next group', async () => {
    const refused = { entries: [document(A), document(B, { summary: '' })] };
    const { run, runtime } = lane([refused, refused, refused, refused, { entries: [document(C)] }], { groups: [[A, B], [C]] });
    expect(await run()).toMatchObject({
      status: 'completed',
      entries: [
        { entryId: A, status: 'selected' },
        { entryId: B, status: 'refused', problems: ['summary: a document has a summary'] },
        { entryId: C, status: 'selected' },
      ],
    });
    expect(runtime.startPublication).toHaveBeenCalledTimes(2);
  });

  it('reports what the automatic rule or the source refused without returning it to the Agent', async () => {
    const { run } = lane([{ entries: [document(A), document(B)] }], {
      overrides: {
        select: async ({ entryId: id }) => (id === A
          ? { status: 'superseded', reason: 'human' }
          : { status: 'rejected', reason: 'source_unusable' }),
      },
    });
    expect(await run()).toMatchObject({
      entries: [
        { entryId: A, status: 'superseded', reason: 'human' },
        { entryId: B, status: 'failed', reason: 'source_unusable' },
      ],
    });
  });

  it('requests no publication after a group that selected nothing', async () => {
    const { run, runtime } = lane([{ entries: [document(A), document(B)] }], {
      overrides: { select: async () => ({ status: 'superseded', reason: 'human' }) },
    });
    await run();
    expect(runtime.startPublication).not.toHaveBeenCalled();
  });

  it('recovers a v1 checkpoint after a timeout, failing only the unwritten entry and continuing', async () => {
    // A shipped Workflow checkpoints revision IDs, even when the current body is replayed.
    const priorRevisionId = '66283b10-3b28-853c-aad9-11d68594fb34';
    const { run } = lane([failure('ThinkPromptTimeoutError'), { entries: [document(C)] }], {
      groups: [[A, B], [C]], checkpoints: { 'group 1: settle': [priorRevisionId] },
    });
    expect(await run()).toMatchObject({
      entries: [
        { entryId: A, status: 'selected', revisionId: priorRevisionId },
        { entryId: B, status: 'failed', reason: 'timeout' },
        { entryId: C, status: 'selected' },
      ],
    });
  });

  it('keeps committed entries and writes the next group after Think interrupts a submission', async () => {
    const interrupted = failure('ThinkPromptError', 'Submission was interrupted after messages were applied.');
    const { run } = lane([{ entries: [document(A)] }, interrupted, { entries: [document(C)] }], {
      groups: [[A, B], [C]],
    });
    expect(await run()).toMatchObject({
      status: 'completed',
      entries: [
        { entryId: A, status: 'selected' },
        { entryId: B, status: 'failed', reason: 'turn_failed' },
        { entryId: C, status: 'selected' },
      ],
    });
  });

  it('records the rejected tool setting for every unwritten entry', async () => {
    const rejected = failure('ThinkPromptError', 'tool_choice: type "tool" and "any" are not supported for this model.');
    const { run, runtime } = lane([rejected]);
    await run();
    expect(runtime.settle).toHaveBeenCalledExactlyOnceWith(RUN, [
      { entryId: A, status: 'failed', reason: 'tool_choice_unsupported' },
      { entryId: B, status: 'failed', reason: 'tool_choice_unsupported' },
    ]);
  });

  it('keeps private provider text out of the lane result and warning channel', async () => {
    const rejected = failure('ThinkPromptError', 'invalid x-api-key: private-example');
    const { run, runtime } = lane([rejected]);
    const result = await run();
    expect(result).toMatchObject({ entries: [{ reason: 'provider_auth_failed' }, { reason: 'provider_auth_failed' }] });
    expect(JSON.stringify(result)).not.toContain('private-example');
    expect(runtime.reportWarning).not.toHaveBeenCalled();
  });

  it('replays an older group without prompting for entries it already recorded as not run', async () => {
    const interrupted = failure('ThinkPromptError', 'Submission was interrupted after messages were applied.');
    const { run, runtime } = lane([interrupted], {
      groups: [[A], [B]],
      checkpoints: { 'group 1: begin': null, 'group 1: settle': [], 'group 1: record': null, 'group 2: record': null },
    });
    expect(await run()).toMatchObject({
      entries: [
        { entryId: A, status: 'failed', reason: 'provider' },
        { entryId: B, status: 'failed', reason: 'not_run' },
      ],
    });
    expect(runtime.beginGroup).not.toHaveBeenCalled();
  });

  it('stops the lane once the provider stays unavailable past its retries', async () => {
    const unavailable = failure('ThinkPromptError', 'Failed after 3 attempts. Last error: Service Unavailable');
    const { run, runtime } = lane([unavailable], { groups: [[A, B], [C]] });
    expect(await run()).toMatchObject({
      status: 'completed',
      entries: [
        { entryId: A, status: 'failed', reason: 'provider' },
        { entryId: B, status: 'failed', reason: 'provider' },
        { entryId: C, status: 'failed', reason: 'not_run' },
      ],
    });
    expect(runtime.beginGroup).toHaveBeenCalledExactlyOnceWith([A, B]);
  });

  it('fails a group\'s unresolved entries once its step budget is spent, keeping what it selected, and goes on', async () => {
    const readConversationBudget = vi.fn<WikiGenerationLaneRuntime['readConversationBudget']>(async () => (
      { modelSteps: 400, spentSteps: 400, tokens: 16_000_000, spentTokens: 3_000_000, requestTokens: 60_000 }
    ));
    const { run, messages } = lane([{ entries: [document(A), document(B, { summary: '' })] }, { entries: [document(C)] }], {
      groups: [[A, B], [C]],
      overrides: { readConversationBudget },
    });
    expect(await run()).toMatchObject({
      status: 'completed',
      entries: [
        { entryId: A, status: 'selected' },
        { entryId: B, status: 'failed', reason: 'budget_exhausted' },
        { entryId: C, status: 'selected' },
      ],
    });
    // No correction went back for the first group; the second group's first answer passed.
    expect(messages).toHaveLength(2);
  });

  it('reports a budget record its Agent cannot read, and fails the group\'s unresolved entries as spent', async () => {
    const { run, runtime } = lane([{ entries: [document(A), document(B, { summary: '' })] }], {
      overrides: { readConversationBudget: async () => ({ unreadable: true }) },
    });
    expect(await run()).toMatchObject({
      entries: [{ entryId: A, status: 'selected' }, { entryId: B, status: 'failed', reason: 'budget_exhausted' }],
    });
    expect(runtime.reportWarning).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ exhaustion: 'unreadable' }), 'conversation_budget',
    );
  });

  it('waits, holding no Agent or sandbox and asking only for admission, until the lane may write', async () => {
    const admitWriting = vi.fn<WikiGenerationLaneRuntime['admitWriting']>()
      .mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true);
    const readSettings = vi.fn(async () => settings);
    const { run, runtime, sleeps } = lane([{ entries: [document(A), document(B)] }], { overrides: { admitWriting, readSettings } });
    expect(await run()).toMatchObject({ status: 'completed', entries: [{ status: 'selected' }, { status: 'selected' }] });
    expect(admitWriting).toHaveBeenCalledTimes(3);
    expect(admitWriting).toHaveBeenCalledWith({ runId: RUN, lane: 0 });
    expect(sleeps).toEqual(['wait to write 1', 'wait to write 2']);
    // The settings are checked when the lane first asks and once more when it may write.
    expect(readSettings).toHaveBeenCalledTimes(2);
    expect(runtime.prepareAgent).toHaveBeenCalledOnce();
    expect(runtime.prepareAgent).toHaveBeenCalledAfter(admitWriting);
  });

  it('fails its entries as admission_timeout once it has waited a day to write', async () => {
    let clock = 0;
    const { run, runtime } = lane([], {
      overrides: { admitWriting: async () => false, now: () => (clock += 60 * 60_000) },
    });
    expect(await run()).toMatchObject({ status: 'unavailable', reason: 'admission_timeout' });
    expect(runtime.failPending).toHaveBeenCalledExactlyOnceWith({ runId: RUN, lane: 0, reason: 'admission_timeout' });
    expect(runtime.prepareAgent).not.toHaveBeenCalled();
    expect(runtime.release).toHaveBeenCalledOnce();
  });

  it('replays an Agent prepared before writing admission existed without asking for it', async () => {
    const admitWriting = vi.fn<WikiGenerationLaneRuntime['admitWriting']>(async () => false);
    const prepared = {
      status: 'prepared',
      context: {
        packageId: 'dlc:daoyuan.pack', releaseId: RELEASE, version: '1.2.0', referenceVersion: 'v54',
        entries: [{ entryId: A, kind: 'character', name: '李青' }, { entryId: B, kind: 'lore', name: '青云宗' }, { entryId: C, kind: 'lore', name: '灵石' }],
      },
      model: 'anthropic:direct/writer@default',
      sdkRevision: SDK_REVISION,
      promptTimeoutMinutes: 120,
      startedAt: 1_000,
    };
    const { run, sleeps, timeouts } = lane([{ entries: [document(A), document(B)] }], {
      checkpoints: { 'prepare agent': prepared },
      overrides: { admitWriting },
    });
    expect(await run()).toMatchObject({ status: 'completed', entries: [{ status: 'selected' }, { status: 'selected' }] });
    expect(admitWriting).not.toHaveBeenCalled();
    expect(sleeps).toEqual([]);
    expect(timeouts).toEqual(['120 minutes']);
  });

  const spent = { ...NO_AGENT_MODEL_USAGE, inputTokens: 52_000, outputTokens: 1_300, modelSteps: 7 };
  it.each<[string, WikiGenerationLaneRuntime['claimUsage'], unknown]>([
    ['what its Agent spent', async () => spent, spent],
    ['no usage when its usage read fails', async () => { throw new Error('Agent unreachable'); }, null],
    ['no usage when reconciliation already reported it', async () => null, null],
  ])('reports %s and what it settled when a lane stops on an error after a turn', async (_, claimUsage, usage) => {
    const storageError = new Error('Agent storage unavailable');
    const beginGroup = vi.fn<WikiGenerationLaneRuntime['beginGroup']>()
      .mockResolvedValueOnce(undefined).mockRejectedValue(storageError);
    const { run, runtime } = lane([{ entries: [document(A)] }], { groups: [[A], [C]], overrides: { beginGroup, claimUsage } });
    await expect(run()).rejects.toBe(storageError);
    expect(runtime.observeInterruption).toHaveBeenCalledExactlyOnceWith({
      runId: RUN, lane: 0, packageId: 'dlc:daoyuan.pack', version: '1.2.0',
      reason: 'interrupted',
      entries: [expect.objectContaining({ entryId: A, status: 'selected' })],
      usage, startedAt: 1_000, finishedAt: 1_000,
    });
    expect(runtime.observeInterruption).toHaveBeenCalledAfter(runtime.failPending);
  });

  it('resumes the remaining images of the lane from a recorded preparation batch', async () => {
    const prepareImages = vi.fn<WikiGenerationLaneRuntime['prepareImages']>()
      .mockResolvedValueOnce({ document: release, pending: 6, created: 24, images: {} })
      .mockResolvedValueOnce({ document: release, pending: 0, created: 6, images: { [A]: [image] } });
    const { run, runtime } = lane([{ entries: [document(A), document(B)] }], {
      checkpoints: { 'prepare images 1': { pending: 30, created: 24, images: null, startedAt: 100 } },
      overrides: { prepareImages },
    });
    await run();
    expect(runtime.select).toHaveBeenCalledWith(expect.objectContaining({ entryId: A, images: [image] }));
    expect(prepareImages.mock.calls.map(([, ids, remaining]) => [ids, remaining])).toEqual([
      [[A, B], 30], [[A, B], 6],
    ]);
  });

  it.each<[string, Partial<WikiGenerationLaneRuntime>, string]>([
    ['the Agent holds no settings', { readSettings: async () => null }, 'settings_missing'],
    ['the SDK commit is gone', { readReferenceIndex: async () => null }, 'sdk_unavailable'],
    ['no container runs here', { prepareAgent: async () => false }, 'sandbox_unavailable'],
  ])('is unavailable and still releases when %s', async (_case, overrides, reason) => {
    const { run, runtime } = lane([], { overrides });
    expect(await run()).toMatchObject({ status: 'unavailable', reason });
    expect(runtime.select).not.toHaveBeenCalled();
    expect(runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason });
    expect(runtime.release).toHaveBeenCalledOnce();
  });

  it('settles the interruption and releases the Agent when the source release disappears', async () => {
    const { run, runtime } = lane([], { overrides: { prepareImages: async () => null } });
    await expect(run()).rejects.toThrow();
    expect(runtime.release).toHaveBeenCalledOnce();
    expect(runtime.failPending).toHaveBeenCalledWith({ runId: RUN, lane: 0, reason: 'image_preparation_failed' });
    expect(runtime.prepareAgent).not.toHaveBeenCalled();
  });

  it('refuses unreadable Workflow input before running any step, under its tag and reason with the decoder issues', async () => {
    const { runtime } = lane([]);
    const step = { executionId: 'wiki-test', do: vi.fn(), prompt: vi.fn(), sleep: vi.fn() };
    const refused = runWikiGenerationLane({ schemaVersion: 2, data: {} }, step, runtime);
    await expect(refused).rejects.toBeInstanceOf(WikiGenerationInputError);
    await expect(refused).rejects.toMatchObject({
      _tag: 'WikiGenerationInputError',
      reason: 'input_invalid',
      cause: { issues: expect.arrayContaining([expect.objectContaining({ path: expect.arrayContaining(['data']) })]) },
    });
    expect(step.do).not.toHaveBeenCalled();
  });
});
