import { describe, expect, it, vi } from 'vitest';

import { LocalPreviewSolverFailureError } from '@daoyuan/previewer/domain/resolver/kernel';
import { type LocalPreviewSolverInputV1 } from '@daoyuan/previewer/domain/resolver/wire';

const resolverWasm = vi.hoisted(() => ({
  initialize: vi.fn(),
  solveJson: vi.fn(),
}));

vi.mock('@daoyuan/previewer/resolver-wasm', () => ({
  default: resolverWasm.initialize,
  solve_json: resolverWasm.solveJson,
}));

import { createDirectBrowserLocalPreviewSolverKernelV1 } from './direct-wasm-resolver-kernel';
import {
  createTerminableLocalPreviewSolverKernelV1,
  WorkshopResolverSolveCancelledError,
  type WorkshopResolverWorkerLike,
} from './wasm-resolver-kernel';
import {
  decodeWorkshopResolverWorkerRequest,
  encodeWorkshopResolverWorkerRequest,
  encodeWorkshopResolverWorkerResponse,
} from './resolver-worker-protocol';

const solverInput: LocalPreviewSolverInputV1 = {
  schemaVersion: 1,
  rootRequirements: [],
  nodes: [],
  limits: {
    maxSolverIterations: 1,
    maxDurationMs: 1,
    cancelRequested: false,
  },
};

describe('browser local Preview WASM resolver kernel', () => {
  it('round-trips a resolver Worker request and rejects other shapes', () => {
    const encoded = encodeWorkshopResolverWorkerRequest({
      kind: 'solve',
      requestId: 1,
      input: solverInput,
    });

    expect(decodeWorkshopResolverWorkerRequest(structuredClone(encoded))).toEqual(encoded);
    expect(() => decodeWorkshopResolverWorkerRequest({
      ...encoded,
      extra: true,
    })).toThrow();
    expect(() => decodeWorkshopResolverWorkerRequest({
      schemaVersion: 2,
      data: encoded,
    })).toThrow();
  });

  it('coalesces initialization, retries a rejection, and reuses the first success', async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    let rejectFirstInitialization: (reason: Error) => void = () => undefined;
    const firstInitialization = new Promise<never>((_resolve, reject) => {
      rejectFirstInitialization = reject;
    });
    resolverWasm.initialize
      .mockReturnValueOnce(firstInitialization)
      .mockResolvedValueOnce({ memory });
    resolverWasm.solveJson.mockReturnValue('{"status":"resolved"}');

    const kernel = createDirectBrowserLocalPreviewSolverKernelV1();
    const failedFirst = kernel.solve(solverInput);
    const failedSecond = kernel.solve(solverInput);
    expect(resolverWasm.initialize).toHaveBeenCalledTimes(1);

    rejectFirstInitialization(new Error('WASM initialization failed'));
    await expect(failedFirst).rejects.toMatchObject({
      stage: 'wasm-initialization',
    });
    await expect(failedSecond).rejects.toMatchObject({
      stage: 'wasm-initialization',
    });

    await expect(kernel.solve(solverInput))
      .resolves.toEqual({ status: 'resolved' });
    await expect(kernel.solve(solverInput))
      .resolves.toEqual({ status: 'resolved' });

    expect(resolverWasm.initialize).toHaveBeenCalledTimes(2);
    expect(resolverWasm.solveJson).toHaveBeenCalledTimes(2);
    expect(kernel.memoryByteLength())
      .toBe(memory.buffer.byteLength);
  });

  it('initializes the disposable kernel from a provider-owned WASM URL', async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    resolverWasm.initialize.mockResolvedValue({ memory });
    resolverWasm.solveJson.mockReturnValue('{"status":"resolved"}');
    const wasmModuleUrl = 'http://127.0.0.1:3001/resolver.wasm';
    const subject = createDirectBrowserLocalPreviewSolverKernelV1({
      wasmModuleUrl,
    });

    await expect(subject.solve(solverInput)).resolves.toEqual({
      status: 'resolved',
    });
    expect(resolverWasm.initialize).toHaveBeenLastCalledWith({
      module_or_path: wasmModuleUrl,
    });
  });

  it('terminates a superseded synchronous solve and dispatches the newest epoch immediately', async () => {
    class FakeWorker {
      readonly messages = new Set<(event: MessageEvent<unknown>) => void>();
      readonly errors = new Set<(event: Event) => void>();
      readonly requests: ReturnType<
        typeof decodeWorkshopResolverWorkerRequest
      >[] = [];
      terminated = false;

      addEventListener(
        type: 'message' | 'error' | 'messageerror',
        listener: ((event: MessageEvent<unknown>) => void) | ((event: Event) => void),
      ): void {
        if (type === 'message') {
          this.messages.add(listener as (event: MessageEvent<unknown>) => void);
        } else {
          this.errors.add(listener as (event: Event) => void);
        }
      }

      removeEventListener(
        type: 'message' | 'error' | 'messageerror',
        listener: ((event: MessageEvent<unknown>) => void) | ((event: Event) => void),
      ): void {
        if (type === 'message') {
          this.messages.delete(listener as (event: MessageEvent<unknown>) => void);
        } else {
          this.errors.delete(listener as (event: Event) => void);
        }
      }

      postMessage(message: unknown): void {
        this.requests.push(decodeWorkshopResolverWorkerRequest(message));
      }

      terminate(): void {
        this.terminated = true;
      }

      resolveLatest(output: unknown): void {
        const request = this.requests.at(-1);
        if (!request) throw new TypeError('Expected resolver request');
        const event = new MessageEvent('message', {
          data: encodeWorkshopResolverWorkerResponse({
            kind: 'result',
            requestId: request.requestId,
            output,
            memoryByteLength: 65_536,
          }),
        });
        for (const listener of this.messages) listener(event);
      }
    }

    const workers: FakeWorker[] = [];
    const subject = createTerminableLocalPreviewSolverKernelV1({
      workerFactory: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker as unknown as WorkshopResolverWorkerLike;
      },
    });

    const oldSolve = subject.solve(solverInput);
    expect(workers[0]?.requests).toHaveLength(1);
    const newestSolve = subject.solve(solverInput);

    await expect(oldSolve).rejects.toBeInstanceOf(
      WorkshopResolverSolveCancelledError,
    );
    expect(workers[0]?.terminated).toBe(true);
    expect(workers[1]?.requests).toHaveLength(1);
    workers[1]?.resolveLatest({ status: 'newest' });
    await expect(newestSolve).resolves.toEqual({ status: 'newest' });
    expect(subject.memoryByteLength()).toBe(65_536);

    const sequentialSolve = subject.solve(solverInput);
    expect(workers).toHaveLength(2);
    workers[1]?.resolveLatest({ status: 'sequential' });
    await expect(sequentialSolve).resolves.toEqual({ status: 'sequential' });
    subject.dispose?.();
    expect(workers[1]?.terminated).toBe(true);
  });

  // #1200: a Worker that failed to load, then one whose WASM download was cut off, before a selection that succeeds.
  it('starts a fresh resolver Worker after a startup failure and ignores the failed Worker', async () => {
    class StartupWorker {
      readonly listeners = new Map<string, Set<(event: Event) => void>>();
      readonly requests: ReturnType<typeof decodeWorkshopResolverWorkerRequest>[] = [];
      terminated = false;

      addEventListener(type: string, listener: (event: Event) => void): void {
        const listeners = this.listeners.get(type) ?? new Set();
        listeners.add(listener);
        this.listeners.set(type, listeners);
      }

      removeEventListener(type: string, listener: (event: Event) => void): void {
        this.listeners.get(type)?.delete(listener);
      }

      postMessage(message: unknown): void {
        this.requests.push(decodeWorkshopResolverWorkerRequest(message));
      }

      terminate(): void {
        this.terminated = true;
      }

      emit(type: string, event: Event): void {
        for (const listener of this.listeners.get(type) ?? []) listener(event);
      }

      reply(response: Parameters<typeof encodeWorkshopResolverWorkerResponse>[0]): void {
        this.emit('message', new MessageEvent('message', { data: encodeWorkshopResolverWorkerResponse(response) }));
      }
    }
    const workers: StartupWorker[] = [];
    const subject = createTerminableLocalPreviewSolverKernelV1({
      workerFactory: () => {
        const worker = new StartupWorker();
        workers.push(worker);
        return worker as unknown as WorkshopResolverWorkerLike;
      },
    });

    const unloaded = subject.solve(solverInput);
    workers[0]!.emit('error', new Event('error'));
    await expect(unloaded).rejects.toMatchObject({ stage: 'worker-load' });
    expect(workers[0]!.terminated).toBe(true);

    const interrupted = subject.solve(solverInput);
    expect(workers).toHaveLength(2);
    workers[1]!.reply({ kind: 'error', requestId: workers[1]!.requests[0]!.requestId, stage: 'wasm-initialization' });
    await expect(interrupted).rejects.toMatchObject({ stage: 'wasm-initialization' });
    expect(workers[1]!.terminated).toBe(true);

    const selected = subject.solve(solverInput);
    expect(workers).toHaveLength(3);
    // A reply from a failed Worker never settles a later selection.
    workers[1]!.reply({ kind: 'result', requestId: workers[2]!.requests[0]!.requestId, output: { status: 'stale' }, memoryByteLength: 1 });
    workers[2]!.reply({ kind: 'result', requestId: workers[2]!.requests[0]!.requestId, output: { status: 'resolved' }, memoryByteLength: 65_536 });
    await expect(selected).resolves.toEqual({ status: 'resolved' });
    expect(subject.memoryByteLength()).toBe(65_536);
  });

  it.each([
    ['error', 'worker-load'],
    ['messageerror', 'worker-communication'],
  ] as const)(
    'classifies a nested Worker %s without exposing its browser event',
    async (eventType, stage) => {
      class FailingWorker {
        readonly listeners = new Map<string, Set<(event: Event) => void>>();

        addEventListener(type: string, listener: (event: Event) => void): void {
          const listeners = this.listeners.get(type) ?? new Set();
          listeners.add(listener);
          this.listeners.set(type, listeners);
        }

        removeEventListener(type: string, listener: (event: Event) => void): void {
          this.listeners.get(type)?.delete(listener);
        }

        postMessage(): void {
          for (const listener of this.listeners.get(eventType) ?? []) {
            listener(new Event(eventType));
          }
        }

        terminate(): void {}
      }

      const subject = createTerminableLocalPreviewSolverKernelV1({
        workerFactory: () => new FailingWorker() as unknown as WorkshopResolverWorkerLike,
      });

      const failure = await subject.solve(solverInput).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(LocalPreviewSolverFailureError);
      expect(failure).toMatchObject({ stage });
    },
  );
});
