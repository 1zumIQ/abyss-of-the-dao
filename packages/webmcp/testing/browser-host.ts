import type { WebMcpModelContext, WebMcpTool, WebMcpToolManager } from '@daoyuan/webmcp/registration';

import { checkedExecute } from './checked-results';

type HostApi = 'toolManager' | 'modelContext';
type HostedDescriptor = Parameters<WebMcpToolManager['registerTool']>[0] | Parameters<WebMcpModelContext['registerTool']>[0];

/** A registered tool as an agent on this host sees and calls it. */
export type HostedWebMcpTool = Readonly<{
  name: string;
  execute: WebMcpTool['execute'];
  descriptor: HostedDescriptor;
  signal: AbortSignal;
}>;

export type InstallWebMcpHostOptions = Readonly<{
  api?: HostApi;
  /** Runs before each registration: it delays one by waiting and refuses one by throwing. */
  beforeRegister?: (name: string, signal: AbortSignal) => unknown;
}>;

/**
 * Gives the current document a WebMCP host that behaves as browsers do: a
 * name registers once and an ended lifetime withdraws the tool at once. Its
 * agent waits for every announced promise and rejects a result that the tool
 * did not describe.
 */
export function installWebMcpHost({ api = 'toolManager', beforeRegister }: InstallWebMcpHostOptions = {}) {
  const tools = new Map<string, HostedWebMcpTool>();
  /** Every registration (`+name`) and withdrawal (`-name`), in order. */
  const changes: string[] = [];
  const announced: Promise<void>[] = [];
  const listeners = new Set<() => void>();
  const changed = (change: string) => {
    changes.push(change);
    for (const listener of [...listeners]) listener();
  };

  async function add(descriptor: HostedDescriptor, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    await beforeRegister?.(descriptor.name, signal);
    signal.throwIfAborted();
    const { name } = descriptor;
    const { outputSchema } = 'naturalLanguageProperties' in descriptor ? descriptor.naturalLanguageProperties : descriptor;
    const execute = checkedExecute({ execute: descriptor.execute, outputSchema });
    if (tools.has(name)) throw new DOMException(`The tool ${name} is already registered`, 'InvalidStateError');
    tools.set(name, { name, execute, descriptor, signal });
    signal.addEventListener('abort', () => {
      tools.delete(name);
      changed(`-${name}`);
    }, { once: true });
    changed(`+${name}`);
  }
  const waitForToolsUntil = (ready: Promise<void>) => { announced.push(ready); };
  const host = api === 'toolManager'
    ? { registerTool: (tool) => add(tool, tool.signal), waitForToolsUntil } satisfies WebMcpToolManager
    : { registerTool: (tool, { signal }) => add(tool, signal), waitForToolsUntil } satisfies WebMcpModelContext;
  Object.defineProperty(api === 'toolManager' ? document.defaultView! : document, api, { configurable: true, value: host });

  return {
    tools,
    changes,
    /** Resolves when every offer announced so far is registered or withdrawn. */
    settled: async () => { await Promise.all(announced); },
    /** Resolves when all of the named tools are registered at the same time. */
    registered: async (...names: readonly string[]) => {
      while (!names.every((name) => tools.has(name))) {
        await new Promise<void>((resolve) => {
          const listener = () => { listeners.delete(listener); resolve(); };
          listeners.add(listener);
        });
      }
    },
  };
}

export function removeWebMcpHosts(): void {
  Reflect.deleteProperty(document, 'modelContext');
  if (document.defaultView) Reflect.deleteProperty(document.defaultView, 'toolManager');
}
