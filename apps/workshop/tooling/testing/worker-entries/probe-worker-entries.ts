import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare, type V4ModuleDefinition } from 'miniflare';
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
 * 2. A Worker bundled from `@daoyuan/monitoring/entry` and `@sentry/cloudflare`
 *    reads each `ctx` property through the wrapped classes' context and
 *    compares it with an unwrapped class's.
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
        for (let wait = 0; wait < 100 && status.status === 'queued'; wait += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          status = await instance.status();
        }
        return Response.json({ outcome: status.status, message: status.error ? String(status.error.message || status.error.name) : null });
      } catch (error) {
        return Response.json({ outcome: 'failed', message: String(error && error.stack || error) });
      }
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

async function probeBuiltWorker(appRoot: string, entrypoints: readonly Entrypoint[]): Promise<string[]> {
  const generatedPath = resolve(appRoot, 'dist/server/wrangler.json');
  const generated = JSON.parse(await readFile(generatedPath, 'utf8')) as Generated;
  const objects = (generated.durable_objects?.bindings ?? []).filter((binding) => binding.script_name === undefined);
  const workflows = generated.workflows ?? [];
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
    }));
    const { workerOptions, main } = unstable_getMiniflareWorkerOptions(configPath);
    if (main === undefined) throw new Error(`${appRoot} has no built Worker entry`);
    const options = convertV4MiniflareOptions({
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
    Object.assign(options.workers[1]!.config, { exports: generated.exports });
    runtime = new Miniflare(options);
    await runtime.ready;
    const read = async (path: string) => await (await runtime!.dispatchFetch(`http://probe${path}`)).json() as {
      outcome: string; message?: string | null; status?: number;
    };
    for (const { name, class_name } of objects) {
      const result = await read(`/object/${name}`);
      const constructed = result.outcome === 'called' || CONSTRUCTED.test(result.message ?? '');
      console.log(`${generated.name} durable object ${class_name}: ${constructed ? 'constructed' : 'FAILED'} (${result.message ?? result.outcome})`);
      if (!constructed) failures.push(`${class_name}: ${result.message}`);
    }
    for (const { binding, class_name } of workflows) {
      const result = await read(`/workflow/${binding}`);
      // A run that started fails on the empty payload or waits on a step; a class workerd could not construct never runs.
      const ran = result.outcome !== 'failed' && result.outcome !== 'queued'
        && !/constructor|Illegal invocation|not exported|is not a class/iu.test(result.message ?? '');
      console.log(`${generated.name} workflow ${class_name}: ${ran ? 'ran' : 'FAILED'} (${result.outcome}${result.message ? `: ${result.message}` : ''})`);
      if (!ran) failures.push(`${class_name}: ${result.outcome} ${result.message}`);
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

const sentryOptions = () => ({ enableRpcTracePropagation: false });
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
    name: 'mechanism',
    modules: true,
    script: bundle.outputFiles[0]!.text,
    compatibilityDate: '2026-10-12',
    compatibilityFlags: ['nodejs_compat', 'enable_ctx_exports'],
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

const failures = [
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
  ]),
  ...await probeBuiltWorker(wikiRoot, [
    { binding: 'IMAGE', entrypoint: 'WikiImageBinding' },
    { binding: 'POINTER', entrypoint: 'WikiCatalogPointerBinding' },
    { binding: 'REFRESH', entrypoint: 'WikiPageRefresh' },
  ]),
];
if (failures.length > 0) {
  console.error(`Worker entries failed in workerd:\n${failures.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('Every wrapped Worker entry starts and runs in workerd.');
}
