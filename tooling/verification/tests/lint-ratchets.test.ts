import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Rule } from 'eslint';
import { RuleTester as NativeRuleTester } from 'oxlint/plugins-dev';
import { afterEach, describe, expect, it } from 'vitest';

import { effectPlugin } from '../effect-rules/oxlint-plugin.mjs';
import { errorCausePlugin } from '../error-causes/eslint-plugin.mjs';
import {
  checkBaselineEntries,
  formatBaseline,
  ratchetRule,
  type Baseline,
} from '../lint-baseline/baseline.mjs';
import { lintTargets, nextBaseline, updateBaselines } from '../lint-baseline/command.ts';

NativeRuleTester.describe = describe;
NativeRuleTester.it = it;
NativeRuleTester.itOnly = it.only;

type NativeRule = Parameters<NativeRuleTester['run']>[1];
const native = (rule: Rule.RuleModule | undefined) => rule as unknown as NativeRule;
const tester = new NativeRuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });
const effectRules = effectPlugin.rules ?? {};
const errorRules = errorCausePlugin.rules ?? {};
// The ratchets read lint-baseline.json; `baseline: false` holds them to their bare detection.
const noBaseline = [{ baseline: false }];

tester.run('no-barrel-import', native(effectRules['no-barrel-import']), {
  valid: [
    "import * as Effect from 'effect/Effect';",
    "import type * as Duration from 'effect/Duration';",
    "export * from 'effect/Schedule';",
    "import { it } from '@effect/vitest';",
  ],
  invalid: [
    { code: "import { Effect } from 'effect';", errors: [{ messageId: 'barrel' }] },
    // Type-only imports pull the same module graph into editors and checkers.
    { code: "import type { Duration } from 'effect';", errors: [{ messageId: 'barrel' }] },
    { code: "export { pipe } from 'effect';", errors: [{ messageId: 'barrel' }] },
    { code: "export * from 'effect';", errors: [{ messageId: 'barrel' }] },
    { code: "const effect = await import('effect');", errors: [{ messageId: 'barrel' }] },
    { code: "type Fiber = import('effect').Fiber.Fiber<void>;", errors: [{ messageId: 'barrel' }] },
  ],
});

tester.run('no-zod-named', native(effectRules['no-zod-named']), {
  valid: [
    "import * as z from 'zod';",
    "import type { z } from 'zod';",
    "import { ZodError } from 'zod';",
    "import { z } from './zod';",
  ],
  invalid: [
    { code: "import { z } from 'zod';", errors: [{ messageId: 'named' }] },
    { code: "import { z as schema, ZodError } from 'zod';", errors: [{ messageId: 'named' }] },
    { code: "import z from 'zod';", errors: [{ messageId: 'named' }] },
    { code: "export { z } from 'zod';", errors: [{ messageId: 'named' }] },
  ],
});

tester.run('run-through-kit', native(effectRules['run-through-kit']), {
  valid: [
    "import { runPromise } from '@daoyuan/effect-kit/run';\nawait runPromise(work);",
    "import * as Effect from 'effect/Effect';\nconst program = Effect.sync(() => 1);",
    // ManagedRuntime and unrelated objects are not the Effect module.
    'runtime.runPromise(program);',
    "import * as Stream from 'effect/Stream';\nStream.runCollect(stream);",
  ],
  invalid: [
    {
      code: "import * as Effect from 'effect/Effect';\nawait Effect.runPromise(program);",
      errors: [{ messageId: 'run', data: { name: 'Effect.runPromise' } }],
    },
    {
      code: "import * as E from 'effect/Effect';\nE.runFork(program);\nE.runSyncExit(program);",
      errors: [{ messageId: 'run' }, { messageId: 'run' }],
    },
    {
      code: "import * as Effect from 'effect/Effect';\nconst runner = { run: Effect.runPromiseExitWith };",
      errors: [{ messageId: 'run', data: { name: 'Effect.runPromiseExitWith' } }],
    },
    {
      code: "import { runCallback as run } from 'effect/Effect';\nrun(program);",
      errors: [{ messageId: 'run', data: { name: 'Effect.runCallback' } }],
    },
    {
      code: "import { Effect } from 'effect';\nEffect.runSync(program);",
      errors: [{ messageId: 'run', data: { name: 'Effect.runSync' } }],
    },
    {
      code: "import * as E from 'effect/Effect';\nconst { runFork, runPromise: run } = E;",
      errors: [{ messageId: 'run', data: { name: 'Effect.runFork' } }, { messageId: 'run', data: { name: 'Effect.runPromise' } }],
    },
    { code: "export { runSync } from 'effect/Effect';", errors: [{ messageId: 'run', data: { name: 'Effect.runSync' } }] },
    { code: "export * as Eff from 'effect/Effect';", errors: [{ messageId: 'reexport' }] },
    { code: "export * from 'effect/Effect';", errors: [{ messageId: 'reexport' }] },
    // A runtime runs Effects too: `ManagedRuntime.make(layer).runPromise(...)`.
    { code: "import * as ManagedRuntime from 'effect/ManagedRuntime';", errors: [{ messageId: 'runtime' }] },
    { code: "import { ManagedRuntime } from 'effect';", errors: [{ messageId: 'runtime' }] },
    { code: "const runtime = await import('effect/ManagedRuntime');", errors: [{ messageId: 'runtime' }] },
  ],
});

tester.run('no-raw-timers', native(effectRules['no-raw-timers']), {
  valid: [
    "import * as Effect from 'effect/Effect';\nEffect.sleep('1 second');",
    'function arm(setTimeout: (callback: () => void) => void) { setTimeout(() => undefined); }',
    'const timers = { setTimeout: 1 };',
    'timers.setTimeout(callback, 5);',
    'let handle: ReturnType<typeof setTimeout> | undefined;',
    'requestAnimationFrame(draw);',
    // A port's members name timers; they start none.
    'type Port = { setTimeout(callback: () => void, delay: number): number; clearTimeout: (handle: number) => void };',
    'interface Port { setInterval(callback: () => void): number }',
    "import { setTimeout } from './timer-port';",
  ],
  invalid: [
    { code: 'setTimeout(callback, 5);', errors: [{ messageId: 'timer', data: { name: 'setTimeout' } }] },
    { code: 'const id = setInterval(tick, 5);\nclearInterval(id);', errors: [{ messageId: 'timer' }, { messageId: 'timer' }] },
    { code: 'clearTimeout(handle);', errors: [{ messageId: 'timer' }] },
    { code: 'globalThis.setTimeout(callback, 5);', errors: [{ messageId: 'timer', data: { name: 'globalThis.setTimeout' } }] },
    { code: 'window.clearTimeout(handle);', errors: [{ messageId: 'timer' }] },
    { code: 'const later = setTimeout;', errors: [{ messageId: 'timer' }] },
    { code: 'await fetch(url, { signal: AbortSignal.timeout(5_000) });', errors: [{ messageId: 'timer', data: { name: 'AbortSignal.timeout' } }] },
    { code: "import { setTimeout } from 'node:timers/promises';\nawait setTimeout(5);", errors: [{ messageId: 'timer', data: { name: 'node:timers/promises' } }] },
    { code: "import { setTimeout as sleep } from 'timers/promises';", errors: [{ messageId: 'timer' }] },
    { code: "import { setInterval } from 'node:timers';", errors: [{ messageId: 'timer', data: { name: 'node:timers' } }] },
    { code: 'const { setTimeout: later } = globalThis;', errors: [{ messageId: 'timer', data: { name: 'globalThis.setTimeout' } }] },
  ],
});

tester.run('no-timer-seam', native(effectRules['no-timer-seam']), {
  valid: [
    { code: "import * as Effect from 'effect/Effect';\nEffect.sleep('100 millis');", options: noBaseline },
    // Handing an Effect-free module the runner's clock is how an owner drives it.
    { code: "import type { TimerPort } from '@daoyuan/effect-kit/timer-port';\nconst timers: TimerPort = runnerTimers(runner);", options: noBaseline },
    { code: "import { type TimerPort } from '@daoyuan/effect-kit/timer-port';\ncreateHostOperationScope({ operation, timers });", options: noBaseline },
    // A port's members name timers; they arm none.
    { code: 'const port = { setTimeout: (callback, delay) => fiber, clearTimeout: (handle) => undefined };', options: noBaseline },
    // The platform globals are `no-raw-timers`' sites.
    { code: 'globalThis.setTimeout(callback, 5);', options: noBaseline },
    { code: 'const { setTimeout: later } = globalThis;', options: noBaseline },
    { code: 'const later = globalThis.setTimeout;', options: noBaseline },
    // An Effect-free entry closure reaches the host-operations kernel, which keeps its TimerPort.
    {
      code: 'timers.setTimeout(callback, 5);\nawait new Promise((resolve) => { timers.setTimeout(resolve, 5); });',
      options: noBaseline,
      filename: fileURLToPath(new URL('../../../packages/tavern-runtime/src/host-operations/deadline.ts', import.meta.url)),
    },
  ],
  invalid: [
    {
      // chat-refresh.ts in #1103: a hand-written poll on a TimerPort.
      code: 'while (isChatSaving()) {\n  await new Promise((resolve) => { timers.setTimeout(resolve, 100); });\n}',
      options: noBaseline,
      errors: [{ messageId: 'seam', data: { name: 'timers.setTimeout' } }],
    },
    { code: 'scope.timers.clearTimeout(handle);', options: noBaseline, errors: [{ messageId: 'seam', data: { name: 'scope.timers.clearTimeout' } }] },
    { code: 'frame.window.setTimeout(callback, 0);', options: noBaseline, errors: [{ messageId: 'seam' }] },
    { code: 'this.timers?.setInterval(tick, 5);', options: noBaseline, errors: [{ messageId: 'seam' }] },
    {
      code: "import { systemTimers, windowTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';",
      options: noBaseline,
      errors: [{ messageId: 'port', data: { name: 'systemTimers' } }, { messageId: 'port', data: { name: 'windowTimers' } }],
    },
    { code: "const port = await import('@daoyuan/effect-kit/timer-port');", options: noBaseline, errors: [{ messageId: 'port' }] },
    // A timer method taken out of a port, renamed or not, arms timers all the same.
    { code: 'const schedule = timers.setTimeout;\nschedule(tick, 100);', options: noBaseline, errors: [{ messageId: 'seam', data: { name: 'timers.setTimeout' } }] },
    {
      code: 'const { setTimeout: schedule } = timers;\nschedule(tick, 100);',
      options: noBaseline,
      errors: [{ messageId: 'seam', data: { name: 'timers.setTimeout' } }],
    },
    {
      code: 'function poll({ setInterval, clearInterval }) { const handle = setInterval(tick, 5); return () => clearInterval(handle); }',
      options: noBaseline,
      errors: [{ messageId: 'seam', data: { name: 'setInterval' } }, { messageId: 'seam', data: { name: 'clearInterval' } }],
    },
  ],
});

tester.run('no-promise-plumbing', native(effectRules['no-promise-plumbing']), {
  valid: [
    { code: "import * as Effect from 'effect/Effect';\nconst saved = save.pipe(Effect.catch(() => Effect.succeed(cached)));", options: noBaseline },
    { code: "import * as Stream from 'effect/Stream';\nconst lines = input.pipe(Stream.catch(() => Stream.empty));", options: noBaseline },
    { code: 'const [a, b] = await Promise.all([readA(), readB()]);', options: noBaseline },
    { code: 'const resolved = Promise.resolve(value);', options: noBaseline },
    // A local `Promise` is not the platform's.
    { code: 'function wrap(Promise) { return new Promise(() => undefined); }', options: noBaseline },
    // Zod's `.catch` takes a fallback value, never a rejection handler.
    { code: 'const evidence = synchronizationSchema.optional().catch(undefined);', options: noBaseline },
    { code: "const label = z.string().catch('');", options: noBaseline },
    { code: 'const sent = sentFilterSchema.catch(DEFAULT_SENT).parse(value);', options: noBaseline },
    { code: 'const hash = selectionSchemaV1.shape.hash.catch(UNKNOWN_HASH);', options: noBaseline },
    // A code-splitting loader needs a Promise: picking one export of a named module is not control flow.
    { code: "const Page = dynamic(() => import('./Page').then((module) => module.Page));", options: noBaseline },
    { code: "const Page = dynamic(() => (\n  import('./Page').then((module) => (\n    module.Page\n  ))\n));", options: noBaseline },
    { code: "const Page = React.lazy(() => import('./Page').then((module) => ({ default: module.Page })));", options: noBaseline },
    { code: 'const user = userSchema.optional().catch(fallback);', options: noBaseline },
  ],
  invalid: [
    { code: 'await new Promise((resolve) => { setTimeout(resolve, 100); });', options: noBaseline, errors: [{ messageId: 'construct' }] },
    { code: 'const result = await Promise.race([read(), timeout(5_000)]);', options: noBaseline, errors: [{ messageId: 'control', data: { name: 'race' } }] },
    { code: 'const { promise, resolve } = Promise.withResolvers();', options: noBaseline, errors: [{ messageId: 'control', data: { name: 'withResolvers' } }] },
    { code: 'void reload(chat).catch(report);', options: noBaseline, errors: [{ messageId: 'chain', data: { name: 'catch' } }] },
    { code: 'void drain.then(slot.release).catch(slot.close);', options: noBaseline, errors: [{ messageId: 'chain', data: { name: 'then' } }, { messageId: 'chain', data: { name: 'catch' } }] },
    { code: 'await write().finally(() => { owned = null; });', options: noBaseline, errors: [{ messageId: 'chain', data: { name: 'finally' } }] },
    { code: 'const loaded = import(url)?.then((module) => module.default);', options: noBaseline, errors: [{ messageId: 'chain' }] },
    // Outside a loader, or with a rejection handler, a dynamic import is ordinary async control.
    { code: "const loaded = import('./Page').then((module) => module.Page);", options: noBaseline, errors: [{ messageId: 'chain' }] },
    { code: "const Page = dynamic(() => import('./Page').then((module) => module.Page, fallback));", options: noBaseline, errors: [{ messageId: 'chain' }] },
    { code: "const Page = dynamic(() => import('./Page').catch(() => Missing));", options: noBaseline, errors: [{ messageId: 'chain' }] },
    // A handler that does more than pick an export is ordinary async work.
    { code: "const Page = dynamic(() => import('./Page').then((module) => initialize(module)));", options: noBaseline, errors: [{ messageId: 'chain' }] },
    { code: "const Page = dynamic(() => import('./Page').then(initialize));", options: noBaseline, errors: [{ messageId: 'chain' }] },
    { code: "const Page = React.lazy(() => import('./Page').then((module) => ({ default: module.Page, extra: setup() })));", options: noBaseline, errors: [{ messageId: 'chain' }] },
    // An async parse returns a Promise: its `.catch` is a rejection handler.
    { code: 'const user = userSchema.parseAsync(input).catch(report);', options: noBaseline, errors: [{ messageId: 'chain', data: { name: 'catch' } }] },
    { code: "const label = z.string().safeParseAsync(input).then(read);", options: noBaseline, errors: [{ messageId: 'chain', data: { name: 'then' } }] },
  ],
});

const effectImport = "import * as Effect from 'effect/Effect';\n";

tester.run('no-try-await', native(effectRules['no-try-await']), {
  valid: [
    { code: 'function parse(text) { try { return JSON.parse(text); } catch { return undefined; } }', options: noBaseline },
    // An await inside a function the try only defines is that function's business.
    { code: 'try { register(async () => { await save(); }); } catch (error) { report(error); }', options: noBaseline },
    // A synchronous parse in an Effect generator still catches its own throw.
    { code: `${effectImport}const f = Effect.gen(function* () { const text = yield* read(); try { return JSON.parse(text); } catch { return null; } });`, options: noBaseline },
    // A native generator's `finally` runs on completion and on early closing.
    { code: 'function* rows(items) { try { yield* items; } finally { close(); } }', options: noBaseline },
    // Only a generator Effect drives ends without throwing into it.
    { code: "import * as Stream from 'effect/Stream';\nconst rows = Stream.fromIterable(function* () { try { yield* items; } finally { close(); } });", options: noBaseline },
    // A parameter that shadows the import is not Effect.
    { code: `${effectImport}function run(Effect) { return Effect.gen(function* () { try { yield* items; } finally { close(); } }); }`, options: noBaseline },
    { code: "import { gen } from 'effect/Effect';\nfunction run(gen) { return gen(function* () { try { yield* items; } finally { close(); } }); }", options: noBaseline },
  ],
  invalid: [
    { code: 'async function f() { try { await frame.reloadChat(); } catch (error) { offerReload(); throw error; } }', options: noBaseline, errors: [{ messageId: 'tryAwait' }] },
    { code: 'async function f() { try { run(); } finally { await release(); } }', options: noBaseline, errors: [{ messageId: 'tryAwait' }] },
    { code: 'async function f() { try { run(); } catch (error) { await report(error); } }', options: noBaseline, errors: [{ messageId: 'tryAwait' }] },
    { code: 'async function f() { try { for await (const chunk of body) use(chunk); } catch { stop(); } }', options: noBaseline, errors: [{ messageId: 'tryAwait' }] },
    // A failed step ends the generator without throwing into it.
    { code: `${effectImport}const f = Effect.fn("x")(function* () { try { yield* read(); } catch (error) { report(error); } });`, options: noBaseline, errors: [{ messageId: 'tryYield' }] },
    { code: `${effectImport}const f = Effect.gen(function* () { try { yield* read(); } finally { release(); } });`, options: noBaseline, errors: [{ messageId: 'tryYield' }] },
    { code: "import { Effect } from 'effect';\nconst f = Effect.fn(function* () { try { yield* read(); } finally { release(); } });", options: noBaseline, errors: [{ messageId: 'tryYield' }] },
    // A named import is the same constructor, aliased or not.
    { code: "import { gen } from 'effect/Effect';\ngen(function* () { try { yield* work; } finally { release(); } });", options: noBaseline, errors: [{ messageId: 'tryYield' }] },
    { code: "import { gen as operation } from 'effect/Effect';\noperation(function* () { try { yield* work; } finally { release(); } });", options: noBaseline, errors: [{ messageId: 'tryYield' }] },
    { code: "import { fn as operation } from 'effect/Effect';\nconst f = operation('x')(function* () { try { yield* work; } catch { recover(); } });", options: noBaseline, errors: [{ messageId: 'tryYield' }] },
  ],
});

tester.run('no-async-outside-effect', native(effectRules['no-async-outside-effect']), {
  valid: [
    "import * as Effect from 'effect/Effect';\nconst load = Effect.tryPromise({ try: async (signal) => (await fetch(url, { signal })).json(), catch: (cause) => new LoadFailed({ cause }) });",
    "import * as Effect from 'effect/Effect';\nconst load = Effect.tryPromise(async () => (await read()).value);",
    "import * as Effect from 'effect/Effect';\nconst load = Effect.promise(async () => settled());",
    "import { runPromise } from '@daoyuan/effect-kit/run';\nconst api = { refresh: (id) => runPromise(refresh(id), { runner }) };",
    // A named import is the same function, aliased or not.
    "import { tryPromise } from 'effect/Effect';\nconst load = tryPromise(async () => fetch(url));",
    "import { tryPromise as attempt } from 'effect/Effect';\nconst load = attempt({ try: async () => fetch(url), catch: (cause) => cause });",
    // Next.js requires a `'use server'` module's exports to be async functions.
    "'use server';\nexport async function save(input) { return runPromise(write(input)); }",
    "'use server';\nexport const save = async (input) => runPromise(write(input));",
  ],
  invalid: [
    { code: 'async function refresh() { await reload(); }', errors: [{ messageId: 'async' }] },
    // Only the exports of a server action module, and only there.
    { code: "'use server';\nasync function write(input) { await store(input); }\nexport async function save(input) { return write(input); }", errors: [{ messageId: 'async' }] },
    { code: "'use server';\nexport async function save(input) { await Promise.all(input.map(async (item) => store(item))); }", errors: [{ messageId: 'async' }] },
    { code: "export async function save(input) { return runPromise(write(input)); }\n'use server';", errors: [{ messageId: 'async' }] },
    { code: 'const refresh = async () => reload();', errors: [{ messageId: 'async' }] },
    { code: 'const api = { async refresh() { await reload(); } };', errors: [{ messageId: 'async' }] },
    // Any other call's callback, or a `tryPromise` of something that is not Effect, runs outside Effect.
    { code: 'register(async () => { await save(); });', errors: [{ messageId: 'async' }] },
    { code: 'client.tryPromise({ try: async () => read(), catch: () => failure });', errors: [{ messageId: 'async' }] },
    // A parameter that shadows the import is not Effect.
    { code: "import * as Effect from 'effect/Effect';\nfunction wrap(Effect) { return Effect.tryPromise(async () => fetch(url)); }", errors: [{ messageId: 'async' }] },
    { code: "import { tryPromise } from 'effect/Effect';\nfunction wrap(tryPromise) { return tryPromise(async () => fetch(url)); }", errors: [{ messageId: 'async' }] },
  ],
});

tester.run('no-patched-time', native(effectRules['no-patched-time']), {
  valid: [
    { code: "const test = makeTestRunner();\nawait test.advance('5 seconds');", options: noBaseline },
    { code: 'vi.fn(); vi.mock("./clock");', options: noBaseline },
    { code: 'clock.useFakeTimers();', options: noBaseline },
    { code: "vi.spyOn(api, 'now');", options: noBaseline },
    { code: "vi.spyOn(Date, 'parse');", options: noBaseline },
  ],
  invalid: [
    {
      code: 'vi.useFakeTimers();\nvi.setSystemTime(0);\nvi.useRealTimers();',
      options: noBaseline,
      errors: [{ messageId: 'patched', data: { name: 'useFakeTimers' } }, { messageId: 'patched' }, { messageId: 'patched' }],
    },
    {
      code: 'await vi.advanceTimersByTimeAsync(5);\nvi.runAllTimers();\nvi.runOnlyPendingTimers();\nexpect(vi.getTimerCount()).toBe(0);',
      options: noBaseline,
      errors: [{ messageId: 'patched' }, { messageId: 'patched' }, { messageId: 'patched' }, { messageId: 'patched' }],
    },
    // A workspace's baseline holds no entry for the tester's virtual file.
    { code: 'vi.useFakeTimers({ shouldAdvanceTime: true });', errors: [{ messageId: 'patched' }] },
    { code: "import { vi as v } from 'vitest';\nv.useFakeTimers();", options: noBaseline, errors: [{ messageId: 'patched' }] },
    { code: 'vitest.setSystemTime(0);', options: noBaseline, errors: [{ messageId: 'patched', data: { name: 'setSystemTime' } }] },
    { code: 'const { setSystemTime, fn } = vi;', options: noBaseline, errors: [{ messageId: 'patched', data: { name: 'setSystemTime' } }] },
    ...['Date', 'performance', 'globalThis.performance'].map((clock) => ({
      code: `vi.spyOn(${clock}, 'now').mockReturnValue(0);`,
      options: noBaseline,
      errors: [{ messageId: 'spied' }],
    })),
  ],
});

tester.run('no-silent-swallow', native(errorRules['no-silent-swallow']), {
  valid: [
    { code: 'try { read(); } catch (error) { log.warn("read failed", error); }', options: noBaseline },
    { code: 'function f() { try { return read(); } catch (error) { return failed(error); } }', options: noBaseline },
    // A probe says in the block what its fallback means.
    { code: 'function f() { try { return read(); } catch { /* Blocked storage reads as empty. */ return null; } }', options: noBaseline },
    // A platform parser fails for one reason: the text is not in its format.
    { code: 'function f(value) { try { return new URL(value).origin; } catch { return null; } }', options: noBaseline },
    { code: 'function f(value) { try { return JSON.parse(value); } catch { return undefined; } }', options: noBaseline },
    { code: 'read().catch((error) => { report(error); });', options: noBaseline },
    // A fallback value is a decision about the failure, not a discard.
    { code: 'read().catch(() => false);', options: noBaseline },
    { code: 'read().catch(() => []);', options: noBaseline },
    { code: 'read().then(() => undefined);', options: noBaseline },
    { code: 'read().finally(() => {});', options: noBaseline },
  ],
  invalid: [
    { code: 'try { read(); } catch {}', options: noBaseline, errors: [{ messageId: 'emptyCatch' }] },
    { code: 'try { read(); } catch (error) {}', options: noBaseline, errors: [{ messageId: 'emptyCatch' }] },
    ...['return null;', 'return false;', 'return fallback;', 'return [];', 'return {} as Row;'].map((body) => ({
      code: `function f() { try { return read(); } catch { ${body} } }`,
      options: noBaseline,
      errors: [{ messageId: 'fallbackCatch' }],
    })),
    // A lint directive is not a reason.
    {
      code: 'function f() { try { return read(); } catch {\n// oxlint-disable-next-line no-undef\nreturn fallback; } }',
      options: noBaseline,
      errors: [{ messageId: 'fallbackCatch' }],
    },
    // A comment explains a swallow to a reader, never to telemetry.
    { code: 'try { read(); } catch {\n  // Storage may be unavailable.\n}', options: noBaseline, errors: [{ messageId: 'emptyCatch' }] },
    { code: 'try { read(); } catch (error) { void error; }', options: noBaseline, errors: [{ messageId: 'emptyCatch' }] },
    { code: 'try { read(); } catch { ; }', options: noBaseline, errors: [{ messageId: 'emptyCatch' }] },
    ...[
      'read().catch(() => undefined);',
      'read().catch(() => null);',
      'read().catch(() => void 0);',
      'read().catch(() => {});',
      'read().catch(async () => { /* best effort */ });',
      'read().catch(function () { return; });',
      'read().catch(noop);',
      'read().catch(utils.noop);',
      'read().then(use, () => undefined);',
      "read()['catch'](() => {});",
      'read().catch((error) => { void error; });',
    ].map((code) => ({ code, options: noBaseline, errors: [{ messageId: 'emptyHandler' }] })),
  ],
});

tester.run('explained-effect-discard', native(errorRules['explained-effect-discard']), {
  valid: [
    "import * as Effect from 'effect/Effect';\nconst saved = save.pipe(Effect.catch((error) => Effect.logWarning('save failed', error)));",
    "import * as Effect from 'effect/Effect';\nconst saved = save.pipe(Effect.catchTag('Offline', () => Effect.succeed(cached)));",
    // A reason directly above the call, or above its statement, keeps the discard.
    "import * as Effect from 'effect/Effect';\nconst closed = close.pipe(\n  // The port is already gone; nobody is left to tell.\n  Effect.ignore,\n);",
    "import * as Effect from 'effect/Effect';\n// A best-effort flush on unload: the page is closing.\nconst flushed = flush.pipe(Effect.catch(() => Effect.void));",
    "const ignored = list.ignore;",
    ...[
      "Effect.catch((error) => Effect.succeed({ status: 'unavailable', cause: error }))",
      // Failing again is a mapping, which `map-error-keeps-cause` checks.
      'Effect.catch(() => Effect.fail(new Refused()))',
      // Selecting a failure and answering it with a value names what is lost.
      "Effect.catchTag('NotFound', () => Effect.succeed(missing))",
      'Effect.catchIf(isAbort, () => Effect.sync(settle))',
      'Effect.match({ onSuccess: show, onFailure: (error) => { showFailure(error); } })',
      'Effect.match({ onSuccess: show, onFailure: showFailure })',
    ].map((call) => `import * as Effect from 'effect/Effect';\nconst saved = save.pipe(${call});`),
    "import * as Effect from 'effect/Effect';\nconst cached = read.pipe(\n  // A cache miss and an unreadable cache both read the origin.\n  Effect.orElseSucceed(() => null),\n);",
    ...[
      'if (Result.isFailure(settled)) report(settled.failure);',
      'return settled;',
      'handle(settled);',
    ].map((use) => `import * as Effect from 'effect/Effect';\nfunction* run() { const settled = yield* Effect.result(step); ${use} }`),
    // A parameter that shadows the import is not the Effect module.
    "import * as Effect from 'effect/Effect';\nconst drop = (Effect) => step.pipe(Effect.ignore);",
  ],
  invalid: [
    { code: "import * as Effect from 'effect/Effect';\nconst closed = close.pipe(Effect.ignore);", errors: [{ messageId: 'discard', data: { name: 'Effect.ignore' } }] },
    { code: "import { ignoreCause } from 'effect/Effect';\nconst closed = close.pipe(ignoreCause);", errors: [{ messageId: 'discard', data: { name: 'Effect.ignoreCause' } }] },
    ...[
      'Effect.catch(() => Effect.void)',
      'Effect.catchCause(() => Effect.succeed(undefined))',
      'Effect.catchDefect(() => { return Effect.void; })',
      "Effect.catchTag('Offline', () => Effect.void)",
      'Effect.catchTags({ Offline: () => Effect.succeed(), Closed: () => Effect.succeed(1) })',
    ].map((call) => ({
      code: `import * as Effect from 'effect/Effect';\nconst saved = save.pipe(${call});`,
      errors: [{ messageId: 'discard' }],
    })),
    {
      code: "import { catchCause as recover, succeed } from 'effect/Effect';\nconst saved = save.pipe(recover(() => succeed()));",
      errors: [{ messageId: 'discard', data: { name: 'Effect.catchCause' } }],
    },
    ...[
      'Effect.orElseSucceed(() => null)',
      'Effect.catch(() => Effect.succeed(null))',
      "Effect.catch((_error) => Effect.sync(() => { setState('failed'); }))",
      'Effect.catchCause(() => { retry(); return read; })',
      "Effect.match({ onSuccess: show, onFailure: () => setState('failed') })",
    ].map((call) => ({
      code: `import * as Effect from 'effect/Effect';\nconst saved = save.pipe(${call});`,
      errors: [{ messageId: 'discard' }],
    })),
    ...['Effect.result(step)', 'step.pipe(Effect.timeout(10), Effect.result)'].map((step) => ({
      code: `import * as Effect from 'effect/Effect';\nfunction* run() { const settled = yield* ${step}; if (Result.isFailure(settled)) return null; return settled.success; }`,
      errors: [{ messageId: 'discard', data: { name: 'Effect.result' } }],
    })),
    // A comment elsewhere is not the reason for this discard.
    {
      code: "import * as Effect from 'effect/Effect';\n// Saves the draft.\n\nconst saved = save.pipe(Effect.ignore);",
      errors: [{ messageId: 'discard' }],
    },
  ],
});

/** A rule that reports every `debugger`, held to a baseline the test supplies. */
function debuggerRatchet(allowed: number) {
  return ratchetRule({
    meta: { type: 'problem', docs: { description: 'test' }, messages: { site: 'A debugger statement.' } },
    create: (_context, report) => ({
      DebuggerStatement(node) { report({ node, messageId: 'site' }); },
    }),
  }, {
    // The tester names the rule itself, so the stub answers for any rule ID.
    lookup: () => ({
      counts: new Proxy({}, { get: () => ({ 'file.ts': allowed }) }) as Baseline,
      key: 'file.ts',
      workspace: 'packages/example',
    }),
  });
}

const effectModule = "import * as Effect from 'effect/Effect';\n";
const portsModule = "import { declareFailures as declare, portStep } from '@daoyuan/effect-kit/ports';\n";

tester.run('no-defect-as-failure', native(errorRules['no-defect-as-failure']), {
  valid: [
    // Converting the refusals it recognizes leaves a bug a defect.
    `${effectModule}step.pipe(Effect.catchDefect((defect) => defect instanceof Refused ? Effect.fail(defect) : Effect.die(defect)));`,
    `${effectModule}step.pipe(Effect.catchDefect((defect) => Effect.fail(new Crashed({ cause: defect }))));`,
    `${effectModule}step.pipe(Effect.catch(Effect.fail));`,
    'other.catchDefect(other.fail);',
    `${effectModule}const run = (Effect) => step.pipe(Effect.catchDefect(Effect.fail));`,
  ].map((code) => ({ code, options: noBaseline })),
  invalid: [
    `${effectModule}step.pipe(Effect.catchDefect(Effect.fail));`,
    `${effectModule}Effect.catchDefect(step, Effect.fail);`,
    `${effectModule}step.pipe(Effect.catchDefect((defect) => Effect.fail(defect)));`,
    `${effectModule}step.pipe(Effect.catchDefect((defect) => { return Effect.fail(defect); }));`,
    `${effectModule}const read = Effect.fn('read')(function* () { yield* step; }, Effect.catchDefect(Effect.fail));`,
    "import { catchDefect, fail as refuse } from 'effect/Effect';\nstep.pipe(catchDefect(refuse));",
  ].map((code) => ({ code, options: noBaseline, errors: [{ messageId: 'defectAsFailure' }] })),
});

tester.run('map-error-keeps-cause', native(errorRules['map-error-keeps-cause']), {
  valid: [
    '(cause) => new ReadFailed({ cause })',
    '(error) => error instanceof ReadFailed ? error : new ReadFailed({ cause: error })',
    '(error) => new ReadFailed({ code: error.code, cause: error })',
    '(error) => new ReadFailed({ cause: error.cause })',
    '({ cause }) => new ReadFailed({ cause })',
    '(error) => { report(error); return failed; }',
    // A named mapper is checked where it is defined, by review.
    'asReadFailed',
  ].flatMap((mapper) => [
    `${effectModule}step.pipe(Effect.mapError(${mapper}));`,
    `${effectModule}Effect.tryPromise({ try: read, catch: ${mapper} });`,
    `${portsModule}portStep(() => read(), ${mapper});`,
  ]).concat(
    `${effectModule}step.pipe(Effect.catch((cause) => Effect.fail(new ReadFailed({ cause }))));`,
    // Another object's `portStep` declares nothing.
    'host.portStep(read, () => new ReadFailed());',
  ),
  invalid: [
    '() => new ReadFailed()',
    '(_error) => new ReadFailed()',
    '(error) => new ReadFailed(error.message)',
    '(error) => error instanceof Gone ? new Missing() : new ReadFailed({ code: error.code })',
    '(error) => new ReadFailed({ error: true })',
    '({ message }) => new ReadFailed(message)',
  ].flatMap((mapper) => [
    `${effectModule}step.pipe(Effect.mapError(${mapper}));`,
    `${effectModule}Effect.try({ try: read, catch: ${mapper} });`,
    `${effectModule}Effect.tryPromise({ try: read, catch: ${mapper} });`,
    `${portsModule}portStep(() => read(), ${mapper});`,
    `${portsModule}step.pipe((self) => declare(self, ${mapper}));`,
  ]).concat(
    "import { mapError } from 'effect/Effect';\nstep.pipe(mapError(() => new ReadFailed()));",
    `${effectModule}step.pipe(Effect.catch(() => Effect.fail(new ReadFailed())));`,
    `${effectModule}step.pipe(Effect.catch((error) => { return Effect.fail(new ReadFailed(error.message)); }));`,
  ).map((code) => ({ code, errors: [{ messageId: 'dropsCause' }] })),
});

describe('a ratchet rule', () => {
  const stale = (count: number) => ({
    messageId: 'staleBaseline',
    data: {
      baselineFile: 'packages/example/lint-baseline.json',
      allowed: '2',
      count: String(count),
      rule: 'rule-to-test/debugger-ratchet',
      command: 'pnpm lint:baseline',
    },
  });

  tester.run('debugger-ratchet', native(debuggerRatchet(2)), {
    valid: ['debugger;\ndebugger;'],
    invalid: [
      {
        code: 'debugger;\ndebugger;\ndebugger;',
        errors: [{ messageId: 'overBaseline' }, { messageId: 'overBaseline' }, { messageId: 'overBaseline' }],
      },
      { code: 'debugger;', errors: [stale(1)] },
      { code: 'const fixed = true;', errors: [stale(0)] },
      // A site behind a directive is reported for Oxlint to suppress and never counts
      // against the baseline, so the directive is used and the count stays at two.
      {
        code: 'debugger;\ndebugger;\n// oxlint-disable-next-line rule-to-test/debugger-ratchet -- reason\ndebugger;',
        errors: [{ messageId: 'site', line: 4 }],
      },
    ],
  });
});

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureRepo(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'daoyuan-lint-baseline-'));
  temporary.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

const lintScript = (targets: string) => JSON.stringify({ scripts: { lint: `node ../../tooling/verification/lint.mjs ${targets} --max-warnings=0` } });

describe('baseline entries the rules never visit', () => {
  it('reports a file that no longer exists and one outside the lint targets', () => {
    const root = fixtureRepo({
      'src/kept.test.ts': '',
      'scripts/outside.test.ts': '',
      'lint-baseline.json': formatBaseline({
        'daoyuan-effect/no-patched-time': { 'src/kept.test.ts': 1, 'src/gone.test.ts': 2, 'scripts/outside.test.ts': 1 },
      }),
    });

    const problems = checkBaselineEntries(root, ['src', 'vitest.config.ts']);

    expect(problems).toEqual([
      expect.stringContaining('scripts/outside.test.ts, which is not linted by this workspace'),
      expect.stringContaining('src/gone.test.ts, which no longer exists'),
    ]);
  });
});

describe('a repository-root baseline', () => {
  it('is rejected, since files outside a workspace cannot be baselined', () => {
    const root = fixtureRepo({ 'packages/a/package.json': '{}', 'lint-baseline.json': '{}\n' });

    expect(checkBaselineEntries(path.join(root, 'packages/a'), ['src'], root)).toEqual([
      expect.stringContaining('at the repository root is not allowed'),
    ]);
  });
});

describe('lint targets', () => {
  it('are the runner arguments that are not options', () => {
    expect(lintTargets('node ../../tooling/verification/lint.mjs src tests vitest.config.ts --max-warnings=0'))
      .toEqual(['src', 'tests', 'vitest.config.ts']);
    expect(lintTargets('node ../tooling/verification/lint.mjs --max-warnings 0 . ../playwright.config.ts'))
      .toEqual(['.', '../playwright.config.ts']);
    expect(lintTargets('tsrs -p tsconfig.json')).toEqual([]);
  });
});

describe('the next baseline', () => {
  const previous: Baseline = { rule: { 'a.ts': 3, 'b.ts': 2, 'gone.ts': 1 } };
  const current: Baseline = { rule: { 'a.ts': 1, 'b.ts': 5, 'new.ts': 4 } };

  it('only lowers or removes entries when pruning', () => {
    expect(nextBaseline(previous, current, 'prune')).toEqual({ rule: { 'a.ts': 1, 'b.ts': 2 } });
  });

  it('records the current counts exactly when adding', () => {
    expect(nextBaseline(previous, current, 'add')).toEqual(current);
  });
});

describe('pnpm lint:baseline', () => {
  const repositoryConfig = path.resolve('.oxlintrc.json');
  const workspace = 'packages/example';
  const fakeTimers = (count: number) => `${'vi.useFakeTimers();\n'.repeat(count)}export {};\n`;

  function staleTree() {
    // The baseline predates parallel fixes: one file improved, one is clean, one was deleted.
    return fixtureRepo({
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
      [`${workspace}/package.json`]: lintScript('src'),
      [`${workspace}/src/improved.test.ts`]: fakeTimers(1),
      [`${workspace}/src/clean.test.ts`]: fakeTimers(0),
      [`${workspace}/src/new.test.ts`]: fakeTimers(2),
      [`${workspace}/lint-baseline.json`]: formatBaseline({
        'daoyuan-effect/no-patched-time': {
          'src/improved.test.ts': 3,
          'src/clean.test.ts': 2,
          'src/deleted.test.ts': 4,
        },
      }),
    });
  }

  const readFixtureBaseline = (root: string) => JSON.parse(readFileSync(path.join(root, workspace, 'lint-baseline.json'), 'utf8')) as Baseline;

  it('prunes stale and missing files without adding new violations', () => {
    const root = staleTree();

    updateBaselines({ repoRoot: root, mode: 'prune', sourceConfig: repositoryConfig });

    expect(readFixtureBaseline(root)).toEqual({ 'daoyuan-effect/no-patched-time': { 'src/improved.test.ts': 1 } });
  });

  it('records new violations only when asked to add', () => {
    const root = staleTree();

    updateBaselines({ repoRoot: root, mode: 'add', sourceConfig: repositoryConfig });

    expect(readFixtureBaseline(root)).toEqual({
      'daoyuan-effect/no-patched-time': { 'src/improved.test.ts': 1, 'src/new.test.ts': 2 },
    });
  });

  it('collects nothing in a workspace whose own overrides hold the rule without a baseline', () => {
    const root = staleTree();
    writeFileSync(path.join(root, workspace, 'oxlint-overrides.json'), JSON.stringify({
      overrides: [{ files: ['src/**'], rules: { 'daoyuan-effect/no-patched-time': ['error', { baseline: false }] } }],
    }));

    updateBaselines({ repoRoot: root, mode: 'add', sourceConfig: repositoryConfig });

    expect(existsSync(path.join(root, workspace, 'lint-baseline.json'))).toBe(false);
  });

  it('refuses to record violations in a file outside every workspace', () => {
    const root = staleTree();
    // E2E-style: a workspace's lint reaches a root file.
    writeFileSync(path.join(root, `${workspace}/package.json`), lintScript('src ../../root.test.ts'));
    writeFileSync(path.join(root, 'root.test.ts'), fakeTimers(1));

    expect(() => updateBaselines({ repoRoot: root, mode: 'add', sourceConfig: repositoryConfig }))
      .toThrow(/outside a workspace cannot be baselined.*root\.test\.ts/u);
    expect(existsSync(path.join(root, 'lint-baseline.json'))).toBe(false);
  });

  it('removes a baseline file that has nothing left', () => {
    const root = staleTree();
    rmSync(path.join(root, workspace, 'src/improved.test.ts'));

    updateBaselines({ repoRoot: root, mode: 'prune', sourceConfig: repositoryConfig });

    expect(existsSync(path.join(root, workspace, 'lint-baseline.json'))).toBe(false);
  });
});
