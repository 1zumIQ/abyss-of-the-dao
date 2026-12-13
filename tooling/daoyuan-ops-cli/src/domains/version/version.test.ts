import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardVersionsProvision, CatalogVersionsProvision, CardExtraction, VersionArtifact } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import type { StepEnvelope, StepFlags } from './steps';
import { runPromise } from '@daoyuan/effect-kit/run';

const runner = vi.hoisted(() => ({ run: undefined as unknown as (path: readonly string[], flags: StepFlags) => Promise<StepEnvelope> }));
vi.mock('./steps', async (importOriginal) => {
  const { portStep } = await import('@daoyuan/effect-kit/ports');
  return {
    ...await importOriginal<typeof import('./steps')>(),
    cliStepRunner: () => (path: readonly string[], flags: StepFlags) => portStep(() => runner.run(path, flags)),
  };
});

const { default: bump } = await import('./bump');
const { default: extract } = await import('./extract');
const { default: generate } = await import('./generate');
const { default: compatibility } = await import('./compatibility/check');
const { default: inspect } = await import('./inspect');
const { versionBumpContract, versionDiffContract } = await import('./contract');

const inspection = { format: 'png' as const, formalName: '《道渊》v5.5.1', detectedCoreVersion: '5.5.1', problems: [], report: {} };

function catalog(overrides: Partial<CatalogVersionsProvision> = {}): CatalogVersionsProvision {
  const extraction: CardExtraction = {
    coreVersion: '5.5.1',
    series: 'v55',
    source: { path: 'packages/data/data/cards/5.5.1/source.json', state: 'created' },
    cover: { path: 'packages/data/data/catalog/versions/v55/cover.png', state: 'reused' },
    inspection,
    provenance: {},
  };
  return {
    inspectCard: async () => inspection,
    extract: async () => extraction,
    diff: async () => ({ summary: {}, diff: {} }),
    register: async () => ({ series: 'v55', path: 'definitions.ts', changes: [], reused: [], card: {}, written: false }),
    refreshImages: async () => { throw new Error('unused'); },
    summaries: async () => { throw new Error('unused'); },
    timestampInputs: () => [],
    ...overrides,
  };
}

function cards(overrides: Partial<CardVersionsProvision> = {}): CardVersionsProvision {
  return {
    checkCompatibility: async () => ({ from: '5.5.0', to: '5.5.1', checks: [], reviewDigest: null }),
    planArtifacts: async () => [],
    writeArtifacts: async () => undefined,
    validate: async () => [],
    ...overrides,
  };
}

describe('version step commands', () => {
  it('fails inspection of a card whose payloads disagree', async () => {
    const { context } = await createTestCapabilityContext({ provision: catalog({
      inspectCard: async () => ({ ...inspection, problems: ['Decoded chara and ccv3 payloads differ'] }),
    }) });
    await expect(runPromise(inspect.run({ card: 'card.png' }, context))).resolves.toMatchObject({ status: 'failed' });
  });

  it('fails extraction instead of overwriting a differing exact source', async () => {
    const provision = catalog({
      extract: async () => ({
        coreVersion: '5.5.0', series: 'v55', inspection, provenance: {},
        source: { path: 'packages/data/data/cards/5.5.0/source.json', state: 'conflict' },
        cover: { path: 'cover.png', state: 'updated' },
      }),
    });
    const { context } = await createTestCapabilityContext({ provision });
    await expect(runPromise(extract.run({ card: 'card.png', version: '5.5.0', apply: true }, context))).resolves.toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('never overwritten'),
    });
  });

  it('refuses to rewrite a historical Manifest and skips current artifacts', async () => {
    const stale: VersionArtifact[] = [{ path: 'm/5.4.2.ts', label: 'manifest:5.4.2', coreVersion: '5.4.2', state: 'stale' }];
    const writeArtifacts = vi.fn(async () => undefined);
    const { context } = await createTestCapabilityContext({ provision: cards({ planArtifacts: async () => stale, writeArtifacts }) });
    await expect(runPromise(generate.run({ apply: true }, context))).resolves.toMatchObject({ status: 'failed', data: { historical: ['5.4.2'] } });
    expect(writeArtifacts).not.toHaveBeenCalled();

    const current = await createTestCapabilityContext({ provision: cards() });
    await expect(runPromise(generate.run({ apply: true }, current.context))).resolves.toMatchObject({ status: 'passed', data: { applied: false } });
    expect(current.steps.map(({ name, status }) => [name, status])).toEqual([['plan-artifacts', 'passed'], ['write-artifacts', 'skipped']]);
  });

  it('accepts exactly the reviewed compatibility facts', async () => {
    const digest = `sha256:${'a'.repeat(64)}`;
    const provision = cards({
      checkCompatibility: async () => ({
        from: '5.5.0', to: '5.5.1', reviewDigest: digest,
        checks: [{ name: 'runtime-protocol', status: 'review', detail: 'scripts changed', items: ['data.extensions.tavern_helper'] }],
      }),
    });
    const { context } = await createTestCapabilityContext({ provision });
    await expect(runPromise(compatibility.run({ from: '5.5.0', to: '5.5.1' }, context))).resolves.toMatchObject({
      status: 'passed', data: { reviewPending: true, reviewAccepted: false },
    });
    await expect(runPromise(compatibility.run({ from: '5.5.0', to: '5.5.1', reviewed: digest }, context))).resolves.toMatchObject({
      data: { reviewPending: false, reviewAccepted: true },
    });
  });

  it('requires exactly one comparison target', () => {
    expect(versionDiffContract.input.safeParse({ from: '5.5.0' }).success).toBe(false);
    expect(versionDiffContract.input.safeParse({ from: '5.5.0', to: '5.5.1', card: 'card.png' }).success).toBe(false);
    expect(versionDiffContract.input.safeParse({ from: '5.5.0', card: 'card.png' }).success).toBe(true);
  });
});

/** A fake set of step commands with per-step envelope data. */
function steps(overrides: Readonly<Record<string, Partial<StepEnvelope>>> = {}) {
  const calls: Array<Readonly<{ path: string; flags: StepFlags }>> = [];
  const defaults: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    'version inspect': { formalName: '《道渊》v5.5.1', payloadsAgree: true },
    'version extract': { source: { state: 'reused' }, cover: { state: 'reused' }, applied: false },
    'version diff': { worldbook: { added: 0, removed: 0 }, regex: { added: 0, removed: 0 } },
    'version compatibility check': { passed: ['source-schema'], review: [], reviewPending: false, reviewDigest: null },
    'version register': { series: 'v55', changes: [], reused: ['card 5.5.1 is already registered'], applied: false },
    'version generate': { applied: false, pending: [] },
    'version build': { ready: true, applied: false, changedFiles: 0 },
    'version summaries update': { counts: { skipped: 311 }, pending: [], applied: false },
    'version validate': { passed: ['registration'], requiredGates: ['pnpm check:affected'] },
  };
  runner.run = async (path, flags) => {
    const name = ['version', ...path.slice(1)].join(' ');
    calls.push({ path: name, flags });
    const override = overrides[name] ?? {};
    return {
      command: `daoyuan ${name}`,
      status: 'passed',
      runId: `run-${calls.length}`,
      durationMs: 1,
      ...override,
      data: { ...defaults[name], ...override.data },
    };
  };
  return calls;
}

const bumpInput = versionBumpContract.input.parse({ from: '5.5.0', to: '5.5.1', card: '/cards/v5.5.1.png' });

describe('version bump', () => {
  beforeEach(() => {
    runner.run = async () => { throw new Error('No fake steps'); };
  });

  it('plans through registration without applying anything after it', async () => {
    const calls = steps({ 'version extract': { data: { source: { state: 'created' } } } });
    const { context, steps: records } = await createTestCapabilityContext({});
    const result = await runPromise(bump.run(bumpInput, context));
    expect(result.status).toBe('passed');
    expect(calls.map(({ path }) => path)).toEqual([
      'version inspect', 'version extract', 'version diff', 'version compatibility check', 'version register',
    ]);
    // An unextracted card is compared directly.
    expect(calls[2]!.flags).toMatchObject({ card: '/cards/v5.5.1.png' });
    expect(calls.every(({ flags }) => !flags.apply)).toBe(true);
    expect(records.filter(({ status }) => status === 'skipped').map(({ name }) => name)).toEqual([
      'images-refresh', 'generate', 'build-inputs', 'summaries-update', 'build', 'validate',
    ]);
    expect(result.data).toMatchObject({ applied: false, next: expect.stringContaining('--apply') });
  });

  it('runs every step in dependency order and reports a rerun with unchanged inputs as reused', async () => {
    const calls = steps();
    const { context } = await createTestCapabilityContext({});
    const result = await runPromise(bump.run({ ...bumpInput, apply: true }, context));
    expect(result.status).toBe('passed');
    expect(calls.map(({ path }) => path)).toEqual([
      'version inspect', 'version extract', 'version diff', 'version compatibility check', 'version register',
      'version generate', 'version build', 'version summaries update', 'version build', 'version validate',
    ]);
    expect(calls[2]!.flags).toMatchObject({ to: '5.5.1' });
    expect(calls[6]!.flags.apply).toBeUndefined();
    expect(calls[8]!.flags.apply).toBe(true);
    const data = result.data as { applied: boolean; steps: Array<{ step: string; outcome: string; runId: string }> };
    expect(data.applied).toBe(false);
    expect(data.steps.find(({ step }) => step === 'register')?.outcome).toMatch(/^reused/u);
    expect(data.steps.find(({ step }) => step === 'generate')?.outcome).toMatch(/^reused/u);
    expect(data.steps.every(({ runId }) => runId.startsWith('run-'))).toBe(true);
  });

  it('stops for review before registration and names the continuation', async () => {
    const digest = `sha256:${'b'.repeat(64)}`;
    const calls = steps({
      'version compatibility check': {
        artifactPath: '.daoyuan/runs/x/compatibility.json',
        data: { reviewPending: true, reviewDigest: digest, review: [{ name: 'runtime-protocol', detail: 'scripts changed' }] },
      },
    });
    const { context } = await createTestCapabilityContext({});
    const result = await runPromise(bump.run({ ...bumpInput, apply: true }, context));
    expect(result.status).toBe('manual_required');
    expect(calls.map(({ path }) => path)).not.toContain('version register');
    expect(result.data).toMatchObject({ next: expect.stringContaining(`--reviewed ${digest}`) });
  });

  it('stops for a commit of the inputs before summaries and the final build', async () => {
    const calls = steps({ 'version build': { data: { ready: false, uncommitted: ['packages/data/data/cards/5.5.1/source.json'] } } });
    const { context } = await createTestCapabilityContext({});
    const result = await runPromise(bump.run({ ...bumpInput, apply: true }, context));
    expect(result.status).toBe('manual_required');
    expect(calls.at(-1)!.path).toBe('version build');
    expect(result.data).toMatchObject({ pending: [{ step: 'build-inputs', items: ['packages/data/data/cards/5.5.1/source.json'] }] });
  });

  it('reports a failed step with its granular command and the completed steps', async () => {
    steps({ 'version generate': { status: 'failed', failedStep: 'plan-artifacts', reason: 'stale' } });
    const { context, debug, steps: records } = await createTestCapabilityContext({});
    const result = await runPromise(bump.run({ ...bumpInput, apply: true }, context));
    expect(result).toMatchObject({ status: 'failed', reason: 'generate: plan-artifacts: stale' });
    expect((result.data as { steps: unknown[] }).steps).toHaveLength(6);
    expect(records.at(-1)).toMatchObject({ name: 'generate', status: 'failed' });
    expect(debug.generate).toEqual({ operation: 'version.generate', input: { apply: true } });
  });
});
