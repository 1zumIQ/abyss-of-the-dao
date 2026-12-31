import * as Effect from 'effect/Effect';
import * as z from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { JsonSchema, WebMcpTool } from '@daoyuan/webmcp/registration';

const jsonValueSchema = z.json();

function isAbortSignal(value: unknown): value is AbortSignal {
  try {
    // The platform getter checks the signal's brand across window realms.
    const getAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')?.get;
    return typeof getAborted?.call(value) === 'boolean';
  } catch {
    // The getter throws for anything that is not a signal, which is the answer.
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
    throw new TypeError('Invalid WebMCP execution context: expected options with an AbortSignal.', { cause: decoded.error });
  }
  return decoded.data;
}

/** The invocation's own cancellation, which is not the lifetime of the registration. */
export type WebMcpExecutionOptions = Readonly<z.output<typeof executionOptionsSchema>>;

type ResultSchema = z.core.JSONSchema.BaseSchema;

/** Object levels a result schema describes at most, and the characters it may take of an agent's context. */
const RESULT_DEPTH = 5;
const RESULT_SCHEMA_CHARS = 8_192;

/**
 * The outline of a result down to `depth` nested objects: its fields,
 * alternatives and fixed values. An agent reads it to find a value, so
 * patterns, limits and deeper levels stay with the owning schema, which types
 * the result.
 */
function outline(schema: ResultSchema, depth: number): JsonSchema {
  const { type, const: value, enum: values, description } = schema;
  const accepts = (name: string) => type === name || (Array.isArray(type) && type.includes(name as never));
  const base = { ...(type && { type }), ...(value !== undefined && { const: value }), ...(values && { enum: values }), ...(description && { description }) };
  const alternatives = schema.anyOf ?? schema.oneOf;
  if (alternatives) {
    // Alternatives that differ only in what the outline leaves out are one.
    const distinct = new Map(alternatives.map((option) => outline(option, depth)).map((option) => [JSON.stringify(option), option]));
    const [only] = distinct.values();
    return distinct.size === 1 ? { ...only, ...base } : { ...base, anyOf: [...distinct.values()] };
  }
  if (accepts('array') && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
    return { ...base, items: outline(schema.items, depth) };
  }
  if (!accepts('object') || depth === 0) return base;
  const { properties, required, additionalProperties: rest } = schema;
  return {
    ...base,
    ...(properties && {
      properties: Object.fromEntries(Object.entries(properties).map(([key, field]) => (
        [key, typeof field === 'object' ? outline(field, depth - 1) : field]
      ))),
    }),
    ...(required && { required }),
    ...(rest !== undefined && { additionalProperties: typeof rest === 'object' ? outline(rest, depth - 1) : rest }),
  };
}

/** Describes a result as deeply as its budget allows, so a tool with many shapes names fewer levels. */
function describeResult(schema: ResultSchema): JsonSchema {
  for (let depth = RESULT_DEPTH; depth > 1; depth -= 1) {
    const described = outline(schema, depth);
    if (JSON.stringify(described).length <= RESULT_SCHEMA_CHARS) return described;
  }
  return outline(schema, 1);
}

export interface CreateWebMcpToolOptions<
  TInputSchema extends z.ZodType,
  TOutputSchema extends z.ZodType,
> extends Omit<WebMcpTool, 'execute' | 'inputSchema' | 'outputSchema'> {
  readonly inputSchema: TInputSchema;
  /** The owning schema of what `execute` returns. It types and describes results, which are not parsed again. */
  readonly outputSchema: TOutputSchema;
  readonly execute: (
    input: z.output<TInputSchema>,
    options: WebMcpExecutionOptions,
  ) => z.output<TOutputSchema> | PromiseLike<z.output<TOutputSchema>>;
}

export function createWebMcpTool<
  TInputSchema extends z.ZodType,
  TOutputSchema extends z.ZodType,
>({
  inputSchema: inputDecoder,
  outputSchema,
  execute,
  ...descriptor
}: CreateWebMcpToolOptions<TInputSchema, TOutputSchema>): WebMcpTool {
  return {
    ...descriptor,
    inputSchema: z.toJSONSchema(inputDecoder, { io: 'input' }),
    outputSchema: describeResult(z.toJSONSchema(outputSchema, { unrepresentable: 'any' })),
    execute: (input, executionOptions) => runPromise(Effect.gen(function* () {
      const invocation = normalizeExecutionOptions(executionOptions);
      const decodedInput = yield* portStep(() => inputDecoder.parseAsync(input));
      const result = yield* portStep(() => execute(decodedInput, invocation));
      return jsonValueSchema.parse(result);
    })),
  };
}
