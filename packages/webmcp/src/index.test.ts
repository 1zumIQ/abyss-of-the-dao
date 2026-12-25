import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  createWebMcpTool,
  registerWebMcpTools,
  type WebMcpModelContext,
  type WebMcpTool,
  type WebMcpToolRegistrationError,
} from './index';
import { hasWebMcpModelContext, reportWebMcpRegistrationFailure } from '@daoyuan/webmcp/model-context';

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

describe('hasWebMcpModelContext', () => {
  it('only detects the canonical document capability', () => {
    const modelContext = { registerTool: async () => undefined };

    expect(hasWebMcpModelContext(createDocument(modelContext))).toBe(true);
    expect(hasWebMcpModelContext(createDocument())).toBe(false);
    expect(hasWebMcpModelContext(createDocument({ registerTool: true }))).toBe(false);
  });
});

describe('createWebMcpTool', () => {
  it.each([
    { host: 'omitted options', options: undefined },
    { host: 'empty options', options: {} },
    { host: 'interaction-only shim', options: { requestUserInteraction: async () => undefined } },
  ])('executes with a usable signal for $host', async ({ options }) => {
    const signals: AbortSignal[] = [];
    const tool = createWebMcpTool({
      name: 'read',
      description: 'Read with optional host cancellation',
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
      name: 'write',
      description: 'Write after validating the invocation',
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
      name: 'read',
      description: 'Read unless cancelled',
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
      name: 'read',
      description: 'Read until cancelled',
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
    ).rejects.toMatchObject({ toolName: 'two', cause: failure } satisfies Partial<WebMcpToolRegistrationError>);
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

    await expect(registration).resolves.toBe(false);
    expect(attemptedTools).toEqual(['one']);
  });

  it.each([
    { failure: 'the abort itself', error: new DOMException('ended', 'AbortError'), quiet: true },
    { failure: 'a refusal', error: new DOMException('duplicate tool', 'InvalidStateError'), quiet: false },
  ])('tells $failure from the other when the owner aborts meanwhile', async ({ error, quiet }) => {
    const controller = new AbortController();
    const registration = registerWebMcpTools(createDocument({
      async registerTool() {
        controller.abort();
        throw error;
      },
    } satisfies WebMcpModelContext), [createTool('one')], controller);

    if (quiet) await expect(registration).resolves.toBe(false);
    else await expect(registration).rejects.toMatchObject({ toolName: 'one', cause: error });
  });
});

describe('reportWebMcpRegistrationFailure', () => {
  it('names the surface and keeps the failure as the cause', () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const cause = new Error('refused');

    reportWebMcpRegistrationFailure('Workshop Draft', cause);

    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      cause, message: expect.stringContaining('Workshop Draft') as string,
    }));
    vi.unstubAllGlobals();
  });
});
