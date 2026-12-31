import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { checkedExecute } from '@daoyuan/webmcp/testing/checked-results';
import { createWebMcpTool } from '@daoyuan/webmcp/tool';

const described = {
  title: 'Tool', description: 'A tool', outputSchema: z.json(), effect: 'none', output: 'trusted',
} as const;

describe('createWebMcpTool', () => {
  it.each([
    { host: 'omitted options', options: undefined },
    { host: 'empty options', options: {} },
    { host: 'interaction-only shim', options: { requestUserInteraction: async () => undefined } },
  ])('executes with a usable signal for $host', async ({ options }) => {
    const signals: AbortSignal[] = [];
    const tool = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      execute: (_input, { signal }) => {
        signal.throwIfAborted();
        signals.push(signal);
        return { aborted: signal.aborted };
      },
    });

    for (let call = 0; call < 2; call += 1) {
      await expect(tool.execute({}, options))
        .resolves.toEqual({ aborted: false });
    }
    expect(signals[0]).not.toBe(signals[1]);
  });

  it.each([
    null,
    false,
    { signal: null },
    { signal: {} },
    { signal: Object.create(AbortSignal.prototype) },
    { signal: { aborted: false, addEventListener() {}, removeEventListener() {} } },
  ])('rejects invalid execution options before business effects: %j', async (options) => {
    const execute = vi.fn(() => ({ saved: true }));
    const tool = createWebMcpTool({
      ...described,
      name: 'write',
      inputSchema: z.object({}),
      execute,
    });

    await expect(tool.execute({}, options))
      .rejects.toThrow(TypeError);
    expect(execute).not.toHaveBeenCalled();
  });

  it('preserves the reason from a signal cancelled before invocation', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Cancelled by the host', 'AbortError');
    controller.abort(reason);
    const tool = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      execute: (_input, { signal }) => {
        signal.throwIfAborted();
        return { read: true };
      },
    });

    await expect(tool.execute({}, { signal: controller.signal })).rejects.toBe(reason);
  });

  it('delivers host cancellation while a tool is running', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Cancelled by the host', 'AbortError');
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const tool = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      execute: (_input, { signal }) => new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        markStarted();
      }),
    });
    const invocation = tool.execute({}, { signal: controller.signal });
    const result = expect(invocation).rejects.toBe(reason);
    await started;
    controller.abort(reason);
    await result;
  });

  it('projects JSON Schema and decodes unknown input before execution', async () => {
    const invocationController = new AbortController();
    const tool = createWebMcpTool({
      ...described,
      name: 'search',
      inputSchema: z.object({
        query: z.string().trim().min(1),
        limit: z.number().int().min(1).max(10).default(5),
      }),
      execute: (input, options) => ({
        schemaVersion: 1,
        query: input.query,
        limit: input.limit,
        signalMatches: options.signal === invocationController.signal,
      }),
    });

    expect(tool.inputSchema).toMatchObject({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1 },
        limit: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
      },
      required: ['query'],
    });
    await expect(
      tool.execute({ query: '  归墟  ' }, { signal: invocationController.signal }),
    ).resolves.toEqual({
      schemaVersion: 1,
      query: '归墟',
      limit: 5,
      signalMatches: true,
    });
    await expect(
      tool.execute({ query: 42 }, { signal: invocationController.signal }),
    ).rejects.toBeInstanceOf(z.ZodError);
  });

  it('rejects results outside the JSON data model', async () => {
    const tool = createWebMcpTool({
      ...described,
      name: 'invalid-result',
      inputSchema: z.object({}),
      // A value the output type cannot hold, as a wrongly typed port may return it.
      execute: () => ({ value: 1n }) as unknown as z.JSONType,
    });

    await expect(
      tool.execute({}, { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(z.ZodError);
  });

  it('describes the fields, alternatives and fixed values of its result', () => {
    const { outputSchema } = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      outputSchema: z.discriminatedUnion('ok', [
        z.object({ ok: z.literal(true), data: z.object({ id: z.uuidv7(), tags: z.array(z.string().max(8)), note: z.string().nullable().optional() }) }),
        z.object({ ok: z.literal(false), code: z.enum(['GONE', 'BUSY']).describe('Why it failed.') }),
      ]),
      execute: () => ({ ok: false, code: 'GONE' } as const),
    });

    expect(outputSchema).toEqual({
      anyOf: [
        {
          type: 'object', additionalProperties: false, required: ['ok', 'data'],
          properties: {
            ok: { type: 'boolean', const: true },
            data: {
              type: 'object', additionalProperties: false, required: ['id', 'tags'],
              properties: {
                id: { type: 'string' },
                tags: { type: 'array', items: { type: 'string' } },
                note: { type: ['string', 'null'] },
              },
            },
          },
        },
        {
          type: 'object', additionalProperties: false, required: ['ok', 'code'],
          properties: { ok: { type: 'boolean', const: false }, code: { type: 'string', enum: ['GONE', 'BUSY'], description: 'Why it failed.' } },
        },
      ],
    });
  });

  it('describes fewer levels of a result with many shapes', () => {
    const shape = (index: number) => z.object({
      view: z.literal(`view-${index}`), content: z.object({ inner: z.object({ hidden: z.string() }), [`field${index}`]: z.string() }),
    });
    const { outputSchema } = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      outputSchema: z.union(Array.from({ length: 40 }, (_, index) => shape(index))),
      execute: () => ({}) as never,
    });
    const text = JSON.stringify(outputSchema);

    expect(text.length).toBeLessThanOrEqual(8_192);
    expect(text).toContain('"const":"view-39"');
    expect(text).not.toContain('hidden');
  });

  it('merges alternatives that differ only below the outline', () => {
    const { outputSchema } = createWebMcpTool({
      ...described,
      name: 'read',
      inputSchema: z.object({}),
      outputSchema: z.union([z.object({ id: z.string().max(3) }), z.object({ id: z.uuidv7() })]),
      execute: () => ({ id: 'one' }),
    });

    expect(outputSchema).toMatchObject({ type: 'object', properties: { id: { type: 'string' } } });
  });

  it('describes a result closely enough for an agent to reject another one', async () => {
    const counted = (result: unknown) => checkedExecute(createWebMcpTool({
      ...described,
      name: 'count',
      inputSchema: z.object({}),
      outputSchema: z.object({ ok: z.literal(true), count: z.int().nullable() }),
      execute: () => result as { ok: true; count: number | null },
    }))({});

    await expect(counted({ ok: true, count: null })).resolves.toEqual({ ok: true, count: null });
    await expect(counted({ ok: true, count: 'many' })).rejects.toThrow('count');
    await expect(counted({ ok: true, count: 1, extra: 1 })).rejects.toThrow('extra');
  });
});
