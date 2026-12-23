import * as Effect from 'effect/Effect';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

const jsonValueSchema = z.json();

function isAbortSignal(value: unknown): value is AbortSignal {
  try {
    // The platform getter checks the signal's brand across window realms.
    const getAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')?.get;
    return typeof getAborted?.call(value) === 'boolean';
  } catch {
    return false;
  }
}

const executionOptionsSchema = z.object({
  // A caller that omits cancellation cannot interrupt this local signal.
  signal: z.custom<AbortSignal>(isAbortSignal).default(() => new AbortController().signal),
}).prefault({});

function normalizeExecutionOptions(value: unknown): WebMcpExecutionOptions {
  const decoded = executionOptionsSchema.safeParse(value);
  if (!decoded.success) {
    throw new TypeError('Invalid WebMCP execution context: expected options with an AbortSignal.');
  }
  return decoded.data;
}

export type JsonValue = z.infer<typeof jsonValueSchema>;
export type WebMcpInputSchema = Readonly<Record<string, unknown>>;

export interface WebMcpToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly untrustedContentHint?: boolean;
}

export type WebMcpExecutionOptions = Readonly<z.output<typeof executionOptionsSchema>>;

export interface WebMcpTool {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly inputSchema: WebMcpInputSchema;
  readonly annotations?: WebMcpToolAnnotations;
  readonly execute: (
    input: unknown,
    options?: unknown,
  ) => Promise<JsonValue>;
}

export interface WebMcpRegisterToolOptions {
  readonly signal: AbortSignal;
}

export interface WebMcpModelContext {
  readonly registerTool: (
    tool: WebMcpTool,
    options: WebMcpRegisterToolOptions,
  ) => Promise<void>;
}

export interface CreateWebMcpToolOptions<
  TInputSchema extends z.ZodType,
  TResult,
> extends Omit<WebMcpTool, 'execute' | 'inputSchema'> {
  readonly inputSchema: TInputSchema;
  readonly execute: (
    input: z.output<TInputSchema>,
    options: WebMcpExecutionOptions,
  ) => TResult | PromiseLike<TResult>;
}

function isWebMcpModelContext(value: unknown): value is WebMcpModelContext {
  return (
    typeof value === 'object'
    && value !== null
    && typeof Reflect.get(value, 'registerTool') === 'function'
  );
}

export function getWebMcpModelContext(
  targetDocument: Document,
): WebMcpModelContext | null {
  const modelContext: unknown = Reflect.get(targetDocument, 'modelContext');
  return isWebMcpModelContext(modelContext) ? modelContext : null;
}

export function createWebMcpTool<
  TInputSchema extends z.ZodType,
  TResult,
>(
  options: CreateWebMcpToolOptions<TInputSchema, TResult>,
): WebMcpTool {
  const {
    inputSchema: inputDecoder,
    execute,
    ...descriptor
  } = options;

  return {
    ...descriptor,
    inputSchema: z.toJSONSchema(inputDecoder, { io: 'input' }),
    execute: (input, executionOptions) => runPromise(Effect.gen(function* () {
      const invocation = normalizeExecutionOptions(executionOptions);
      const decodedInput = yield* portStep(() => inputDecoder.parseAsync(input));
      const result = yield* portStep(() => execute(decodedInput, invocation));
      return jsonValueSchema.parse(result);
    })),
  };
}

/** Reports one surface's failed registration, as the browser reports an uncaught error. */
export function reportWebMcpRegistrationFailure(surface: string, error: unknown): void {
  const reporter: unknown = Reflect.get(globalThis, 'reportError');
  if (typeof reporter === 'function') {
    Reflect.apply(reporter, globalThis, [error]);
    return;
  }
  console.error(`[${surface}] WebMCP registration failed.`, error);
}

/**
 * Registers the tools until `controller` aborts, and answers whether they are
 * registered. A failed tool withdraws the others by aborting `controller` and
 * rejects; an owner that aborts first only ends the registration.
 */
export function registerWebMcpTools(
  targetDocument: Document,
  tools: readonly WebMcpTool[],
  controller: AbortController,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const modelContext = getWebMcpModelContext(targetDocument);
    if (modelContext === null) {
      return false;
    }

    return yield* Effect.gen(function* () {
      controller.signal.throwIfAborted();
      for (const tool of tools) {
        controller.signal.throwIfAborted();
        yield* portStep(() => modelContext.registerTool(tool, { signal: controller.signal }));
      }
      return true;
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => {
        if (controller.signal.aborted) return Effect.succeed(false);
        controller.abort(error);
        return Effect.fail(error);
      }),
    );
  }));
}
