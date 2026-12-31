import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

// Every page that offers tools loads this module, with or without a host. It
// must not import `./tool`, which carries the schema library.

export type JsonSchema = Readonly<Record<string, unknown>>;

/**
 * One tool as a surface defines it, for every host. `effect` and `output` are
 * hints for an agent and grant nothing: the page and its server decide what a
 * call may do.
 */
export interface WebMcpTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly outputSchema: JsonSchema;
  /** The most a call can do: read, change what is easily changed back, or change it for good. */
  readonly effect: 'none' | 'modifies' | 'consequential';
  /** Whether results carry only this site's own text, or also what other people wrote. */
  readonly output: 'trusted' | 'untrusted';
  readonly execute: (input: unknown, options?: unknown) => Promise<unknown>;
}

/** The page's `window.toolManager`: the registration's lifetime is part of the tool. */
export type WebMcpToolManager = Readonly<{
  registerTool: (tool: Readonly<{
    name: string;
    naturalLanguageProperties: Pick<WebMcpTool, 'title' | 'description' | 'inputSchema' | 'outputSchema'> & Readonly<{
      annotations: Readonly<{ effectHint: WebMcpTool['effect']; outputTrustHint: WebMcpTool['output'] }>;
    }>;
    execute: WebMcpTool['execute'];
    signal: AbortSignal;
  }>) => Promise<void>;
  waitForToolsUntil?: (ready: Promise<void>) => void;
}>;

/** Chrome's trial `document.modelContext`, whose lifetime is a second argument. */
export type WebMcpModelContext = Readonly<{
  registerTool: (
    tool: Pick<WebMcpTool, 'name' | 'title' | 'description' | 'inputSchema' | 'outputSchema' | 'execute'> & Readonly<{
      annotations: Readonly<{ readOnlyHint: boolean; consequentialHint: boolean; untrustedContentHint: boolean }>;
    }>,
    options: Readonly<{ signal: AbortSignal }>,
  ) => Promise<void>;
  waitForToolsUntil?: (ready: Promise<void>) => void;
}>;

/** The one host a document registers its tools on. */
export type WebMcpHost = Readonly<{
  register: (tool: WebMcpTool, signal: AbortSignal) => Promise<void>;
  /** Tells agents to wait for `ready` before they read the tools, where the host can. */
  announce: (ready: Promise<void>) => void;
}>;

function hostAt<Host extends WebMcpToolManager | WebMcpModelContext>(owner: object, key: string): Host | null {
  const candidate: unknown = Reflect.get(owner, key);
  return typeof candidate === 'object' && candidate !== null
    && typeof Reflect.get(candidate, 'registerTool') === 'function'
    ? candidate as Host
    : null;
}

/**
 * Selects the document's host: the current API when the browser has it, else
 * the trial API. A tool the selected host refuses stays refused, so nothing
 * registers it on the other one.
 */
export function selectWebMcpHost(targetDocument: Document): WebMcpHost | null {
  const view = targetDocument.defaultView;
  // Without a window the document is not active, and every host refuses it.
  if (view === null) return null;
  const toolManager = hostAt<WebMcpToolManager>(view, 'toolManager');
  if (toolManager !== null) {
    return {
      register: ({ name, effect, output, execute, ...naturalLanguage }, signal) => toolManager.registerTool({
        name,
        naturalLanguageProperties: {
          ...naturalLanguage,
          annotations: { effectHint: effect, outputTrustHint: output },
        },
        execute,
        signal,
      }),
      announce: (ready) => toolManager.waitForToolsUntil?.(ready),
    };
  }
  const modelContext = hostAt<WebMcpModelContext>(targetDocument, 'modelContext');
  return modelContext && {
    register: ({ effect, output, ...tool }, signal) => modelContext.registerTool({
      ...tool,
      annotations: {
        readOnlyHint: effect === 'none',
        consequentialHint: effect === 'consequential',
        untrustedContentHint: output === 'untrusted',
      },
    }, { signal }),
    announce: (ready) => modelContext.waitForToolsUntil?.(ready),
  };
}

/** Whether `error` is only how the browser answers a registration that `signal` ended. */
function endedBy(signal: AbortSignal, error: unknown): boolean {
  return signal.aborted && (error === signal.reason || (error instanceof DOMException && error.name === 'AbortError'));
}

/** Registers the tools in turn. One refusal withdraws the others by aborting `controller`. */
const registerAll = Effect.fn('webmcp.register-tools')(function* (
  host: WebMcpHost,
  tools: readonly WebMcpTool[],
  controller: AbortController,
) {
  const { signal } = controller;
  for (const tool of tools) {
    if (signal.aborted) return;
    yield* portStep(() => host.register(tool, signal)).pipe(Effect.catch((cause) => {
      if (endedBy(signal, cause)) return Effect.void;
      const refusal = new Error(`The browser did not register the WebMCP tool ${tool.name}.`, { cause });
      controller.abort(refusal);
      return Effect.fail(refusal);
    }));
  }
});

/** Raises one surface's failed registration, as the browser raises an uncaught error. */
function reportRegistrationFailure(surface: string, cause: unknown): void {
  const failure = new Error(`[${surface}] WebMCP registration failed.`, { cause });
  const reporter: unknown = Reflect.get(globalThis, 'reportError');
  if (typeof reporter === 'function') Reflect.apply(reporter, globalThis, [failure]);
  else console.error(failure);
}

/**
 * Offers one surface's tools until the returned function withdraws them. Only
 * a document with a host loads the tools, and agents wait for them there. A
 * failure is reported and leaves the page as it is without WebMCP.
 */
export function offerWebMcpTools(
  surface: string,
  loadTools: Effect.Effect<readonly WebMcpTool[], unknown>,
  options: Readonly<{ runner?: EffectRunner }> = {},
): (() => void) | undefined {
  const host = selectWebMcpHost(document);
  if (host === null) return undefined;
  const controller = new AbortController();
  const offer = fork(loadTools.pipe(
    // A failed load no longer matters once the surface is gone.
    Effect.catch((error) => (controller.signal.aborted ? Effect.succeed([]) : Effect.fail(error))),
    Effect.andThen((tools) => registerAll(host, tools, controller)),
    Effect.catch((error) => Effect.sync(() => { reportRegistrationFailure(surface, error); })),
  ), options);
  host.announce(runPromise(Effect.asVoid(Fiber.await(offer))));
  return () => controller.abort();
}
