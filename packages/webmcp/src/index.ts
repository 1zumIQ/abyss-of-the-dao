import { z } from 'zod';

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
  signal: z.custom<AbortSignal>(isAbortSignal).optional(),
}).prefault({});

function normalizeExecutionOptions(value: unknown): WebMcpExecutionOptions {
  const decoded = executionOptionsSchema.safeParse(value);
  if (!decoded.success) {
    throw new TypeError('Invalid WebMCP execution context: expected options with an AbortSignal.');
  }
  return {
    // Some hosts omit cancellation; a local signal cannot observe host cancellation.
    signal: decoded.data.signal ?? new AbortController().signal,
  };
}

export type JsonValue = z.infer<typeof jsonValueSchema>;
export type WebMcpInputSchema = Readonly<Record<string, unknown>>;

export interface WebMcpToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly untrustedContentHint?: boolean;
}

export interface WebMcpExecutionOptions {
  readonly signal: AbortSignal;
}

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
    async execute(input, executionOptions) {
      const invocation = normalizeExecutionOptions(executionOptions);
      const decodedInput = await inputDecoder.parseAsync(input);
      const result = await execute(decodedInput, invocation);
      return jsonValueSchema.parse(result);
    },
  };
}

export async function registerWebMcpTools(
  targetDocument: Document,
  tools: readonly WebMcpTool[],
  controller: AbortController,
): Promise<boolean> {
  const modelContext = getWebMcpModelContext(targetDocument);
  if (modelContext === null) {
    return false;
  }

  try {
    controller.signal.throwIfAborted();
    for (const tool of tools) {
      controller.signal.throwIfAborted();
      await modelContext.registerTool(tool, { signal: controller.signal });
    }
    return true;
  } catch (error) {
    controller.abort(error);
    throw error;
  }
}
