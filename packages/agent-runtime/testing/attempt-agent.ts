import type { Workspace } from '@cloudflare/computer';
import { vi } from 'vitest';

import type { AgentSandbox, AgentSandboxCommandResult } from '@daoyuan/agent-runtime/sandbox';

/** A Think submission as `listSubmissions` reports it, with only what attempt Agents read. */
type MemorySubmission = { status: 'pending' | 'running' | 'completed'; createdAt: number };

/**
 * Gives an attempt Agent the state the Agents SDK gives it: Think's workspace
 * file system, the object's storage, whose asynchronous and synchronous KV
 * APIs share one store, as they do in a SQLite-backed object, its name and its
 * submissions, which a test adds as its Workflow would.
 */
export function memoryAttemptAgentState(agent: object, name: string) {
  const files = new Map<string, string>();
  const stored = new Map<string, unknown>();
  const submissions: MemorySubmission[] = [];
  const fs = {
    rm: vi.fn(async (path: string) => {
      files.delete(path);
      for (const file of [...files.keys()]) if (file.startsWith(`${path}/`)) files.delete(file);
    }),
    mkdir: vi.fn(async () => undefined),
    writeFile: async (path: string, content: string) => {
      files.set(path, content);
    },
    readFile: vi.fn(async (path: string, options: 'utf8' | Parameters<Workspace['fs']['readFile']>[1]) => {
      const content = files.get(path);
      if (content === undefined) throw Object.assign(new Error('no such path'), { code: 'ENOENT' });
      if (options === 'utf8' || options.encoding === 'utf8') return content;
      const { byteOffset = 0, byteLength } = options;
      const bytes = new TextEncoder().encode(content).subarray(byteOffset, byteLength === undefined ? undefined : byteOffset + byteLength);
      return new Response(bytes).body;
    }),
  };
  Object.defineProperty(agent, 'workspace', { value: { fs } });
  Object.defineProperty(agent, 'ctx', {
    value: {
      storage: {
        put: async (key: string, value: unknown) => { stored.set(key, value); },
        get: async (key: string) => stored.get(key),
        kv: {
          put: (key: string, value: unknown) => { stored.set(key, value); },
          get: (key: string) => stored.get(key),
        },
      },
    },
  });
  Object.defineProperty(agent, 'name', { value: name });
  Object.defineProperty(agent, 'listSubmissions', {
    value: async ({ status, limit }: { status?: MemorySubmission['status']; limit?: number } = {}) => (
      submissions.filter((submission) => status === undefined || submission.status === status).slice(0, limit)
    ),
  });
  return { files, stored, fs, submissions };
}

/** A private bucket holding the objects of one published SDK commit under `prefix`. */
export function memorySdkBucket(prefix: string, objects: Readonly<Record<string, string>>) {
  return {
    get: vi.fn(async (key: string) => {
      const content = key.startsWith(prefix) ? objects[key.slice(prefix.length)] : undefined;
      return content === undefined
        ? null
        : { text: async () => content, json: async () => JSON.parse(content) as unknown };
    }),
  };
}

/** An attempt's sandbox object, as the Worker's namespace gives it; `started` is whether it runs containers. */
export function fakeAgentSandbox(started = true) {
  return {
    startCheckout: vi.fn(async () => started),
    writeMaterial: vi.fn(async () => undefined),
    bootstrapCheckout: vi.fn(async () => undefined),
    readDocumentBytes: vi.fn<AgentSandbox['readDocumentBytes']>(async () => null),
    searchSdkDocuments: vi.fn<AgentSandbox['searchSdkDocuments']>(async () => []),
    runCommand: vi.fn(async (): Promise<AgentSandboxCommandResult> => (
      { kind: 'exited', exitCode: 0, output: 'done', truncated: false }
    )),
    release: vi.fn(async () => undefined),
  };
}
