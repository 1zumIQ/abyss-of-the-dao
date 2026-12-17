import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { build } from 'esbuild';
import {
  convertV4MiniflareOptions,
  Miniflare,
  type V4ModuleDefinition,
  type V4WorkerdStructuredLog,
} from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

/**
 * Proves in workerd what Node tests with stubbed platform classes cannot:
 * that every wrapped Worker export of the built Workshop and Wiki starts and
 * runs there. Run after `pnpm build:cloudflare`.
 *
 * 1. Each built Worker boots with its Durable Object and Workflow bindings,
 *    and a probe Worker constructs every Durable Object and Agent, starts
 *    every Workflow and calls every named entrypoint. The Script Review
 *    Outbound entrypoint answers a request from its `ctx.props`.
 *    Payload-driven Workflows reject an empty payload and report it once
 *    under their operation and a named kind. An Agent Workflow is rejected by
 *    the Agents SDK before its run. Retention has no payload: Wiki's rejects a
 *    missing reader, and Workshop's fails closed first without its zone flag.
 * 2. A Worker bundled from `@daoyuan/monitoring/entry` and `@sentry/cloudflare`
 *    reads each `ctx` property through the wrapped classes' context and
 *    compares it with an unwrapped class's.
 *
 * The Workers' own output, which includes the failure records the probe
 * provokes, is captured: a passing probe prints one line per check, and a
 * failing one prints the captured output in full.
 */

const workshopRoot = resolve(import.meta.dirname, '../../..');
const wikiRoot = resolve(workshopRoot, '../wiki');

type Generated = Readonly<{
  name: string;
  main: string;
  compatibility_date: string;
  compatibility_flags?: string[];
  rules?: unknown;
  durable_objects?: Readonly<{ bindings: readonly Readonly<{ name: string; class_name: string; script_name?: string }>[] }>;
  workflows?: readonly Readonly<{ binding: string; name: string; class_name: string }>[];
  exports?: Record<string, unknown>;
}>;

type Entrypoint = Readonly<{ binding: string; entrypoint: string; props?: Record<string, unknown>; fetch?: string }>;

/**
 * What a Workflow started with an empty payload does: its run rejects the
 * payload and reports that once, under `operation` and a named kind; or, for
 * an Agent Workflow, the Agents SDK rejects the start before the run, because
 * only `agent.runWorkflow()` supplies the Agent context, and nothing is
 * reported.
 */
type WorkflowExpectation = Readonly<{ rejects: string }> | Readonly<{ operation: string }> | Readonly<{ agent: true }>;

const AGENT_CONTEXT_REJECTION = /AgentWorkflow requires __agentName/u;

const PROBE_SCRIPT = `
const probe = async (call) => {
  try { await call(); return { outcome: 'called' }; }
  catch (error) { return { outcome: 'rejected', message: String(error && error.message || error) }; }
};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, kind, binding] = url.pathname.split('/');
    if (kind === 'object') {
      const namespace = env[binding];
      return Response.json(await probe(() => namespace.get(namespace.idFromName('probe')).__daoyuanProbe()));
    }
    if (kind === 'workflow') {
      try {
        const instance = await env[binding].create({ params: {} });
        let status = await instance.status();
        // A run that has not ended may still write its failure record.
        for (let wait = 0; wait < 100 && (status.status === 'queued' || status.status === 'running'); wait += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          status = await instance.status();
        }
        return Response.json({
          outcome: status.status,
          message: status.error ? String(status.error.message || status.error.name) : null,
          instanceId: instance.id,
        });
      } catch (error) {
        return Response.json({ outcome: 'failed', message: String(error && error.stack || error) });
      }
    }
    if (kind === 'output') {
      // A marker on each console stream after everything logged before it.
      const marker = url.searchParams.get('marker');
      console.error(marker);
      console.warn(marker);
      return new Response(null, { status: 204 });
    }
    if (kind === 'entrypoint') {
      const target = url.searchParams.get('fetch');
      if (target !== null) {
        try { return Response.json({ outcome: 'fetched', status: (await env[binding].fetch(target)).status }); }
        catch (error) { return Response.json({ outcome: 'rejected', message: String(error && error.message || error) }); }
      }
      return Response.json(await probe(() => env[binding].__daoyuanProbe()));
    }
    return new Response(null, { status: 404 });
  },
};
`;

/** An RPC call to a method the object lacks reaches it constructed; anything else is the construction's failure. */
const CONSTRUCTED = /does not implement|is not a function|does not have|has no method|not found on/iu;

async function moduleDefinitions(main: string): Promise<V4ModuleDefinition[]> {
  const root = dirname(main);
  const files = (await readdir(root, { recursive: true })).map((file) => resolve(root, file)).filter((file) => file !== main);
  return [main, ...files].flatMap<V4ModuleDefinition>((path) => /\.m?js$/u.test(path)
    ? [{ type: 'ESModule', path }]
    : /\.wasm$/u.test(path) ? [{ type: 'CompiledWasm', path }] : []);
}

type ProbeResult = Readonly<{
  outcome: string;
  message?: string | null;
  status?: number;
  instanceId?: string;
}>;

type FailureRecord = Readonly<{
  event?: unknown;
  executionId?: unknown;
  operation?: unknown;
  error?: Readonly<{ kind?: unknown; reason?: unknown; code?: unknown }>;
}>;

function readRecord(message: string): FailureRecord | undefined {
  try {
    const value: unknown = JSON.parse(message);
    return typeof value === 'object' && value !== null ? value as FailureRecord : undefined;
  } catch {
    // Plain text, such as a runtime warning, is output but no record.
    return undefined;
  }
}

const OUTPUT_MARKER = 'daoyuan-probe-output-marker:';

/**
 * What the Workers of one runtime wrote, held back from a passing probe: it
 * includes the failure records the probe provokes on purpose.
 */
class CapturedOutput {
  readonly #logs: V4WorkerdStructuredLog[] = [];
  #markers = 0;

  constructor(readonly label: string) {}

  readonly handle = (log: V4WorkerdStructuredLog): void => {
    this.#logs.push(log);
  };

  /** The `workshop.failure` records of one Workflow instance. */
  failureRecords(executionId: string): readonly FailureRecord[] {
    return this.#logs.flatMap((log) => {
      const record = readRecord(log.message);
      return record?.event === 'workshop.failure' && record.executionId === executionId ? [record] : [];
    });
  }

  /**
   * Returns once a marker the probe Worker wrote on both console streams has
   * arrived, so everything the Workers wrote before it has arrived too. Each
   * round asks for a new marker, which also gives the streams time to be read.
   */
  async settle(send: (path: string) => Promise<void>): Promise<void> {
    const issued: string[] = [];
    for (let round = 0; round < 50; round += 1) {
      this.#markers += 1;
      const marker = `${OUTPUT_MARKER}${this.#markers}:`;
      issued.push(marker);
      await send(`/output/?marker=${encodeURIComponent(marker)}`);
      if (issued.some((written) => this.#logs.filter((log) => log.message.includes(written)).length >= 2)) return;
    }
    throw new Error(`${this.label}: the Workers' output did not arrive`);
  }

  print(): void {
    const logs = this.#logs.filter(({ message }) => !message.includes(OUTPUT_MARKER));
    console.error(`--- output of ${this.label}${logs.length === 0 ? ': none' : ''} ---`);
    for (const { level, message } of logs) {
      if (level === 'error' || level === 'warn') console.error(message);
      else console.log(message);
    }
  }
}

const outputs: CapturedOutput[] = [];

function captureOutput(label: string): CapturedOutput {
  const output = new CapturedOutput(label);
  outputs.push(output);
  return output;
}

function describeRecord(record: FailureRecord): string {
  const error = record.error ?? {};
  return [record.operation, error.kind, error.reason ?? error.code]
    .filter((part) => typeof part === 'string').join(' ');
}

/** Whether a Workflow started with an empty payload reported what it should, and the line that says so. */
function checkWorkflowReport(
  expectation: WorkflowExpectation | undefined,
  result: ProbeResult,
  output: CapturedOutput,
): Readonly<{ ok: boolean; summary: string }> {
  if (expectation === undefined) {
    return { ok: false, summary: 'no expected report: add this Workflow to the probe\'s list' };
  }
  const records = result.instanceId === undefined ? [] : output.failureRecords(result.instanceId);
  if ('rejects' in expectation) {
    return {
      ok: result.outcome === 'errored' && result.message?.includes(expectation.rejects) === true,
      summary: result.message ?? result.outcome,
    };
  }
  if ('agent' in expectation) {
    return AGENT_CONTEXT_REJECTION.test(result.message ?? '') && records.length === 0
      ? {
        ok: true,
        summary: 'rejected by the Agents SDK before its run, as expected: an Agent Workflow starts only through agent.runWorkflow()',
      }
      : {
        ok: false,
        summary: `expected the Agents SDK's rejection and no failure record; got ${records.length} record(s) and: ${result.message}`,
      };
  }
  const [record] = records;
  const kind = record?.error?.kind;
  if (
    records.length === 1 && record?.operation === expectation.operation
    && typeof kind === 'string' && kind !== 'UnknownFailure'
  ) {
    return { ok: true, summary: `rejected the empty payload and reported it once: ${describeRecord(record)}` };
  }
  return {
    ok: false,
    summary: `expected one failure record of ${expectation.operation} under a named kind; got ${records.length}`
      + (records.length === 0 ? '' : `: ${records.map(describeRecord).join('; ')}`),
  };
}

async function probeBuiltWorker(
  appRoot: string,
  entrypoints: readonly Entrypoint[],
  workflowExpectations: Readonly<Record<string, WorkflowExpectation>>,
): Promise<string[]> {
  const generatedPath = resolve(appRoot, 'dist/server/wrangler.json');
  const generated = JSON.parse(await readFile(generatedPath, 'utf8')) as Generated;
  const objects = (generated.durable_objects?.bindings ?? []).filter((binding) => binding.script_name === undefined);
  const workflows = generated.workflows ?? [];
  const output = captureOutput(generated.name);
  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-worker-entries-'));
  const failures: string[] = [];
  let runtime: Miniflare | undefined;
  try {
    const configPath = join(directory, 'wrangler.json');
    await writeFile(configPath, JSON.stringify({
      name: 'built',
      main: resolve(dirname(generatedPath), generated.main),
      compatibility_date: generated.compatibility_date,
      compatibility_flags: generated.compatibility_flags,
      no_bundle: true,
      rules: generated.rules,
      durable_objects: { bindings: objects },
      // The deployed lifecycle and storage of each Durable Object class.
      exports: generated.exports,
    }));
    const { workerOptions, main } = unstable_getMiniflareWorkerOptions(configPath);
    if (main === undefined) throw new Error(`${appRoot} has no built Worker entry`);
    const options = convertV4MiniflareOptions({
      handleStructuredLogs: output.handle,
      workers: [{
        name: 'probe',
        modules: true,
        script: PROBE_SCRIPT,
        compatibilityDate: generated.compatibility_date,
        compatibilityFlags: generated.compatibility_flags,
        durableObjects: Object.fromEntries(objects.map(({ name, class_name }) => [name, { className: class_name, scriptName: 'built' }])),
        // The built Worker declares no Workflow itself, so each runs once, from this binding.
        workflows: Object.fromEntries(workflows.map(({ binding, name, class_name }) => [binding, { name, className: class_name, scriptName: 'built' }])),
        serviceBindings: Object.fromEntries(entrypoints.map(({ binding, entrypoint, props }) => [
          binding, { name: 'built', entrypoint, ...(props === undefined ? {} : { props }) },
        ])),
      }, {
        ...workerOptions,
        name: 'built',
        modulesRules: undefined,
        modulesRoot: dirname(main),
        modules: await moduleDefinitions(main),
        outboundService: () => new Response(null, { status: 404 }),
      }],
    });
    // The conversion rebuilds the exports of bound Durable Objects only; the
    // shipped ones also configure the entrypoints' cache and deleted classes.
    Object.assign(options.workers[1]!.config, { exports: generated.exports });
    runtime = new Miniflare(options);
    await runtime.ready;
    const dispatch = (path: string) => runtime!.dispatchFetch(`http://probe${path}`);
    const read = async (path: string) => await (await dispatch(path)).json() as ProbeResult;
    for (const { name, class_name } of objects) {
      const result = await read(`/object/${name}`);
      const constructed = result.outcome === 'called' || CONSTRUCTED.test(result.message ?? '');
      console.log(`${generated.name} durable object ${class_name}: ${constructed ? 'constructed' : 'FAILED'} (${result.message ?? result.outcome})`);
      if (!constructed) failures.push(`${class_name}: ${result.message}`);
    }
    const started: Array<Readonly<{ class_name: string; result: ProbeResult }>> = [];
    for (const { binding, class_name } of workflows) started.push({ class_name, result: await read(`/workflow/${binding}`) });
    if (started.length > 0) await output.settle(async (path) => { await (await dispatch(path)).arrayBuffer(); });
    for (const { class_name, result } of started) {
      // A run that started fails on the empty payload or waits on a step; a class workerd could not construct never runs.
      const ran = result.outcome !== 'failed' && result.outcome !== 'queued'
        && !/constructor|Illegal invocation|not exported|is not a class/iu.test(result.message ?? '');
      const report = checkWorkflowReport(workflowExpectations[class_name], result, output);
      console.log(`${generated.name} workflow ${class_name}: ${
        !ran ? `FAILED (${result.outcome}${result.message ? `: ${result.message}` : ''})`
          : report.ok ? `ran, ${report.summary}` : `FAILED (${report.summary})`
      }`);
      if (!ran) failures.push(`${class_name}: ${result.outcome} ${result.message}`);
      else if (!report.ok) failures.push(`${class_name}: ${report.summary}`);
    }
    for (const { binding, entrypoint, fetch } of entrypoints) {
      const result = await read(`/entrypoint/${binding}${fetch === undefined ? '' : `?fetch=${encodeURIComponent(fetch)}`}`);
      const ok = fetch === undefined
        ? result.outcome === 'called' || CONSTRUCTED.test(result.message ?? '')
        : result.outcome === 'fetched' && result.status === 403;
      console.log(`${generated.name} entrypoint ${entrypoint}: ${ok ? 'ok' : 'FAILED'} (${result.status ?? result.message ?? result.outcome})`);
      if (!ok) failures.push(`${entrypoint}: ${JSON.stringify(result)}`);
    }
  } finally {
    await runtime?.dispose();
    await rm(directory, { force: true, recursive: true });
  }
  return failures;
}

const MECHANISM_WORKER = `
import * as Sentry from '@sentry/cloudflare';
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { observeAgentClass, observeObjectClass } from '@daoyuan/monitoring/entry';

const sentryOptions = () => ({ cacheClient: false });
const observation = { install() {}, reportUncaught() {} };
const NAMES = ['id', 'storage', 'props', 'exports', 'container'];

function readContext(ctx) {
  return Object.fromEntries(NAMES.map((name) => {
    try {
      const value = ctx[name];
      return [name, value === undefined ? 'undefined' : typeof value];
    } catch (error) {
      return [name, 'threw: ' + String(error && error.message || error)];
    }
  }));
}

export class RawObject extends DurableObject {
  context() { return readContext(this.ctx); }
}
class ObjectBase extends DurableObject {
  context() { return { ...readContext(this.ctx), sql: typeof this.ctx.storage.sql.exec }; }
  count() { return 1; }
  countFromItself() { return typeof this.count(); }
}
export const WrappedObject = Sentry.instrumentDurableObjectWithSentry(sentryOptions, observeObjectClass(ObjectBase, {
  kind: 'durable_object', label: 'probe_object', platformBase: DurableObject, observation,
}));
class AgentBase extends DurableObject {
  context() { return readContext(this.ctx); }
}
export const WrappedAgent = Sentry.instrumentDurableObjectWithSentry(sentryOptions, observeAgentClass(AgentBase, {
  alarmOperation: 'probe_agent_alarm', observation,
}));
export class RawEntrypoint extends WorkerEntrypoint {
  context() { return readContext(this.ctx); }
}
class EntrypointBase extends WorkerEntrypoint {
  context() { return readContext(this.ctx); }
}
export const WrappedEntrypoint = Sentry.withSentry(sentryOptions, observeObjectClass(EntrypointBase, {
  kind: 'entrypoint', label: 'probe_entrypoint', platformBase: WorkerEntrypoint, observation,
}));

const object = (namespace) => namespace.get(namespace.idFromName('probe'));
export default {
  async fetch(_request, env) {
    return Response.json({
      rawObject: await object(env.RAW_OBJECT).context(),
      wrappedObject: await object(env.WRAPPED_OBJECT).context(),
      wrappedObjectSelfCall: await object(env.WRAPPED_OBJECT).countFromItself(),
      wrappedAgent: await object(env.WRAPPED_AGENT).context(),
      rawEntrypoint: await env.RAW_ENTRYPOINT.context(),
      wrappedEntrypoint: await env.WRAPPED_ENTRYPOINT.context(),
    });
  },
};
`;

async function probeWrapperMechanics(): Promise<string[]> {
  const bundle = await build({
    stdin: { contents: MECHANISM_WORKER, resolveDir: workshopRoot, loader: 'js' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd', 'worker', 'react-server', 'import'],
    mainFields: ['module', 'main'],
    external: ['cloudflare:*', 'node:*'],
    logLevel: 'silent',
  });
  const runtime = new Miniflare(convertV4MiniflareOptions({
    handleStructuredLogs: captureOutput('wrapper mechanics').handle,
    name: 'mechanism',
    modules: true,
    script: bundle.outputFiles[0]!.text,
    // Dates from 2025-11-17 enable `ctx.exports` (`enable_ctx_exports`) by default.
    compatibilityDate: '2026-10-12',
    compatibilityFlags: ['nodejs_compat'],
    durableObjects: {
      RAW_OBJECT: { className: 'RawObject', useSQLite: true },
      WRAPPED_OBJECT: { className: 'WrappedObject', useSQLite: true },
      WRAPPED_AGENT: { className: 'WrappedAgent', useSQLite: true },
    },
    serviceBindings: {
      RAW_ENTRYPOINT: { name: 'mechanism', entrypoint: 'RawEntrypoint', props: { attemptId: 'probe' } },
      WRAPPED_ENTRYPOINT: { name: 'mechanism', entrypoint: 'WrappedEntrypoint', props: { attemptId: 'probe' } },
    },
  }));
  try {
    const report = await (await runtime.dispatchFetch('http://probe/')).json() as Record<string, unknown>;
    console.log(`wrapper mechanics: ${JSON.stringify(report)}`);
    const failures: string[] = [];
    const { sql, ...wrappedObject } = report.wrappedObject as Record<string, string>;
    if (JSON.stringify(wrappedObject) !== JSON.stringify(report.rawObject)) failures.push('a wrapped object reads its context differently');
    if (sql !== 'function') failures.push('a wrapped object cannot reach SQL storage');
    if (JSON.stringify(report.wrappedAgent) !== JSON.stringify(report.rawObject)) failures.push('a wrapped Agent reads its context differently');
    if (JSON.stringify(report.wrappedEntrypoint) !== JSON.stringify(report.rawEntrypoint)) failures.push('a wrapped entrypoint reads its context differently');
    if (report.wrappedObjectSelfCall !== 'number') failures.push('a wrapped synchronous method returned a promise to its own object');
    return failures;
  } finally {
    await runtime.dispose();
  }
}

const WORKSHOP_WORKFLOWS: Readonly<Record<string, WorkflowExpectation>> = {
  // The probe sets no vars, so Workshop's zone flag is off.
  ResponseStoreRetentionWorkflow: { rejects: 'Workshop is disabled' },
  WorkshopValidationWorkflow: { operation: 'run_validation_workflow' },
  WorkshopReleasePublicationWorkflow: { operation: 'run_publication_workflow' },
  WikiPublicationWorkflow: { operation: 'run_wiki_publication_workflow' },
  WorkshopScriptReviewWorkflow: { agent: true },
  WorkshopWikiGenerationWorkflow: { agent: true },
};

let failures: string[];
try {
  failures = [
    ...await probeWrapperMechanics(),
    ...await probeBuiltWorker(workshopRoot, [
      {
        binding: 'OUTBOUND',
        entrypoint: 'WorkshopScriptReviewOutbound',
        props: { attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37201', allow: [] },
        // Allowed by nothing: the entrypoint refuses it from its props.
        fetch: 'https://example.com/',
      },
      { binding: 'PUBLICATION_STEPS', entrypoint: 'WorkshopPublicationStepEntrypoint' },
    ], WORKSHOP_WORKFLOWS),
    ...await probeBuiltWorker(wikiRoot, [
      { binding: 'IMAGE', entrypoint: 'WikiImageBinding' },
      { binding: 'POINTER', entrypoint: 'WikiCatalogPointerBinding' },
      { binding: 'REFRESH', entrypoint: 'WikiPageRefresh' },
    ], { ResponseStoreRetentionWorkflow: { rejects: 'Response Store metadata reader unavailable' } }),
  ];
} catch (error) {
  for (const output of outputs) output.print();
  throw error;
}
if (failures.length > 0) {
  for (const output of outputs) output.print();
  console.error(`Worker entries failed in workerd:\n${failures.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('Every wrapped Worker entry starts and runs in workerd.');
}
