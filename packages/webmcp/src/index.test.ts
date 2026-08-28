import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createWebMcpTool,
  getWebMcpModelContext,
  registerWebMcpTools,
  type WebMcpModelContext,
  type WebMcpTool,
} from './index';

function createDocument(modelContext?: unknown): Document {
  return { modelContext } as unknown as Document;
}

function createTool(name: string): WebMcpTool {
  return createWebMcpTool({
    name,
    description: `Run ${name}`,
    inputSchema: z.object({}),
    execute: () => ({ schemaVersion: 1, name }),
  });
}

describe('getWebMcpModelContext', () => {
  it('only detects the canonical document capability', () => {
    const modelContext = { registerTool: async () => undefined };

    expect(getWebMcpModelContext(createDocument(modelContext))).toBe(modelContext);
    expect(getWebMcpModelContext(createDocument())).toBeNull();
    expect(getWebMcpModelContext(createDocument({ registerTool: true }))).toBeNull();
  });
});

describe('createWebMcpTool', () => {
  it('projects JSON Schema and decodes unknown input before execution', async () => {
    const invocationController = new AbortController();
    const tool = createWebMcpTool({
      name: 'search',
      description: 'Search published knowledge',
      inputSchema: z.object({
        query: z.string().trim().min(1),
        limit: z.number().int().min(1).max(10).default(5),
      }),
      annotations: {
        readOnlyHint: true,
        untrustedContentHint: true,
      },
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
      name: 'invalid-result',
      description: 'Return an invalid result',
      inputSchema: z.object({}),
      execute: () => ({ value: 1n }),
    });

    await expect(
      tool.execute({}, { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(z.ZodError);
  });
});

describe('registerWebMcpTools', () => {
  it('is a no-op when the canonical capability is absent', async () => {
    const controller = new AbortController();

    await expect(
      registerWebMcpTools(createDocument(), [createTool('one')], controller),
    ).resolves.toBe(false);
    expect(controller.signal.aborted).toBe(false);
  });

  it('registers a batch under one signal and abort removes the batch', async () => {
    const activeTools = new Set<string>();
    const registrationSignals: AbortSignal[] = [];
    const modelContext: WebMcpModelContext = {
      async registerTool(tool, options) {
        activeTools.add(tool.name);
        registrationSignals.push(options.signal);
        options.signal.addEventListener('abort', () => activeTools.delete(tool.name), {
          once: true,
        });
      },
    };
    const controller = new AbortController();

    await expect(
      registerWebMcpTools(
        createDocument(modelContext),
        [createTool('one'), createTool('two')],
        controller,
      ),
    ).resolves.toBe(true);
    expect(activeTools).toEqual(new Set(['one', 'two']));
    expect(registrationSignals).toEqual([controller.signal, controller.signal]);

    controller.abort();

    expect(activeTools).toEqual(new Set());
  });

  it('rolls back earlier tools when part of a batch fails', async () => {
    const failure = new DOMException('duplicate tool', 'InvalidStateError');
    const activeTools = new Set<string>();
    const attemptedTools: string[] = [];
    const modelContext: WebMcpModelContext = {
      async registerTool(tool, options) {
        attemptedTools.push(tool.name);
        if (tool.name === 'two') {
          throw failure;
        }
        activeTools.add(tool.name);
        options.signal.addEventListener('abort', () => activeTools.delete(tool.name), {
          once: true,
        });
      },
    };
    const controller = new AbortController();

    await expect(
      registerWebMcpTools(
        createDocument(modelContext),
        [createTool('one'), createTool('two'), createTool('three')],
        controller,
      ),
    ).rejects.toBe(failure);
    expect(attemptedTools).toEqual(['one', 'two']);
    expect(controller.signal.aborted).toBe(true);
    expect(activeTools).toEqual(new Set());
  });

  it('does not continue a batch after its lifecycle is aborted mid-registration', async () => {
    let finishFirstRegistration: (() => void) | undefined;
    const attemptedTools: string[] = [];
    const modelContext: WebMcpModelContext = {
      async registerTool(tool) {
        attemptedTools.push(tool.name);
        if (tool.name === 'one') {
          await new Promise<void>((resolve) => {
            finishFirstRegistration = resolve;
          });
        }
      },
    };
    const controller = new AbortController();
    const registration = registerWebMcpTools(
      createDocument(modelContext),
      [createTool('one'), createTool('two')],
      controller,
    );

    await Promise.resolve();
    controller.abort();
    finishFirstRegistration?.();

    await expect(registration).rejects.toMatchObject({ name: 'AbortError' });
    expect(attemptedTools).toEqual(['one']);
  });
});
