import { portStep } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installWebMcpHost, removeWebMcpHosts } from '@daoyuan/webmcp/testing/browser-host';

import { offerWebMcpTools, selectWebMcpHost, type WebMcpTool } from '@daoyuan/webmcp/registration';

function tool(name: string, overrides: Partial<WebMcpTool> = {}): WebMcpTool {
  return {
    name,
    title: `Title of ${name}`,
    description: `Run ${name}`,
    inputSchema: { type: 'object' },
    outputSchema: { type: 'string' },
    effect: 'none',
    output: 'untrusted',
    execute: async () => name,
    ...overrides,
  };
}

const offer = (...tools: readonly WebMcpTool[]) => offerWebMcpTools('Test page', Effect.succeed(tools));
const apis = ['toolManager', 'modelContext'] as const;

describe('WebMCP registration', () => {
  const reportError = vi.fn();
  beforeEach(() => {
    reportError.mockClear();
    vi.stubGlobal('document', { defaultView: {} });
    vi.stubGlobal('reportError', reportError);
  });
  afterEach(() => {
    removeWebMcpHosts();
    vi.unstubAllGlobals();
  });

  it('prefers the current host when the document has both', async () => {
    const current = installWebMcpHost({ api: 'toolManager' });
    const trial = installWebMcpHost({ api: 'modelContext' });

    offer(tool('one'));
    await current.settled();

    expect([...current.tools.keys()]).toEqual(['one']);
    expect(trial.changes).toEqual([]);
  });

  it.each([
    { document: 'without a host', page: { defaultView: {} } },
    { document: 'whose hosts register nothing', page: { defaultView: { toolManager: {} }, modelContext: { registerTool: true } } },
    { document: 'outside a window', page: { defaultView: null, modelContext: { registerTool: async () => undefined } } },
  ])('loads no tools for a document $document', ({ page }) => {
    vi.stubGlobal('document', page);
    const loadTools = vi.fn(() => []);

    expect(selectWebMcpHost(document)).toBeNull();
    expect(offerWebMcpTools('Test page', Effect.sync(loadTools))).toBeUndefined();
    expect(loadTools).not.toHaveBeenCalled();
  });

  it('describes a tool to the current host', async () => {
    const host = installWebMcpHost({ api: 'toolManager' });

    offer(tool('one', { effect: 'consequential' }));
    await host.settled();

    expect(host.tools.get('one')!.descriptor).toMatchObject({
      name: 'one',
      naturalLanguageProperties: {
        title: 'Title of one',
        description: 'Run one',
        inputSchema: { type: 'object' },
        outputSchema: { type: 'string' },
        annotations: { effectHint: 'consequential', outputTrustHint: 'untrusted' },
      },
    });
  });

  it.each([
    { effect: 'none', output: 'untrusted', readOnlyHint: true, consequentialHint: false, untrustedContentHint: true },
    { effect: 'modifies', output: 'trusted', readOnlyHint: false, consequentialHint: false, untrustedContentHint: false },
    { effect: 'consequential', output: 'untrusted', readOnlyHint: false, consequentialHint: true, untrustedContentHint: true },
  ] as const)('describes a tool with effect $effect to the trial host', async ({ effect, output, ...annotations }) => {
    const host = installWebMcpHost({ api: 'modelContext' });

    offer(tool('one', { effect, output }));
    await host.settled();

    expect(host.tools.get('one')!.descriptor).toMatchObject({
      name: 'one', title: 'Title of one', description: 'Run one', outputSchema: { type: 'string' }, annotations,
    });
  });

  describe.each(apis)('on %s', (api) => {
    it('withdraws every tool with one lifetime', async () => {
      const host = installWebMcpHost({ api });
      const withdraw = offer(tool('one'), tool('two'))!;
      await host.settled();
      expect([...host.tools.keys()]).toEqual(['one', 'two']);

      withdraw();

      expect(host.tools.size).toBe(0);
      expect(reportError).not.toHaveBeenCalled();
    });

    it('withdraws the tools before a refused one, reports it and registers no more', async () => {
      const refusal = new DOMException('not allowed', 'NotAllowedError');
      const host = installWebMcpHost({ api, beforeRegister: (name) => { if (name === 'two') throw refusal; } });

      offer(tool('one'), tool('two'), tool('three'));
      await host.settled();

      expect(host.changes).toEqual(['+one', '-one']);
      expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        message: expect.stringContaining('Test page') as string,
        cause: expect.objectContaining({ message: expect.stringContaining('two') as string, cause: refusal }) as unknown,
      }));
    });
  });

  it('does not offer a refused tool to the other host', async () => {
    const current = installWebMcpHost({ api: 'toolManager', beforeRegister: () => { throw new DOMException('not allowed', 'NotAllowedError'); } });
    const trial = installWebMcpHost({ api: 'modelContext' });

    offer(tool('one'));
    await current.settled();

    expect(trial.changes).toEqual([]);
  });

  it('announces readiness before the tools are loaded', async () => {
    const host = installWebMcpHost();
    let finishLoading!: (tools: readonly WebMcpTool[]) => void;
    offerWebMcpTools('Test page', Effect.promise(() => new Promise((resolve) => { finishLoading = resolve; })));

    const ready = host.settled().then(() => [...host.tools.keys()]);
    finishLoading([tool('one')]);

    await expect(ready).resolves.toEqual(['one']);
  });

  it('registers nothing more and reports nothing once withdrawn during a registration', async () => {
    let finishFirst!: () => void;
    const host = installWebMcpHost({ beforeRegister: () => new Promise<void>((resolve) => { finishFirst = resolve; }) });
    const withdraw = offer(tool('one'), tool('two'))!;
    await vi.waitFor(() => expect(finishFirst).toBeDefined());

    withdraw();
    finishFirst();
    await host.settled();

    expect(host.changes).toEqual([]);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports a refusal that arrives after the surface was withdrawn', async () => {
    const refusal = new DOMException('duplicate tool', 'InvalidStateError');
    const surface: { withdraw?: () => void } = {};
    const host = installWebMcpHost({ beforeRegister: () => { surface.withdraw!(); throw refusal; } });

    surface.withdraw = offer(tool('one'));
    await host.settled();

    expect(reportError).toHaveBeenCalledOnce();
  });

  it.each([{ withdrawn: false, reports: 1 }, { withdrawn: true, reports: 0 }])(
    'reports tools that fail to load only while the surface is offered (withdrawn: $withdrawn)',
    async ({ withdrawn, reports }) => {
      const host = installWebMcpHost();
      const withdraw = offerWebMcpTools('Test page', portStep(() => Promise.reject(new Error('offline'))))!;
      if (withdrawn) withdraw();
      await host.settled();

      expect(reportError).toHaveBeenCalledTimes(reports);
    },
  );
});
