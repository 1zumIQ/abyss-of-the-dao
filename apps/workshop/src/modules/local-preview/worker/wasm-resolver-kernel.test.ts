import { describe, expect, it, vi } from 'vitest';

import {
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverInputV1,
} from '@/modules/local-preview/domain';

const resolverWasm = vi.hoisted(() => ({
  initialize: vi.fn(),
  solveJson: vi.fn(),
}));

vi.mock('#resolver-wasm', () => ({
  default: resolverWasm.initialize,
  solve_json: resolverWasm.solveJson,
}));

import {
  createDirectBrowserLocalPreviewSolverKernelV1,
  directBrowserLocalPreviewSolverKernelV1,
} from './direct-wasm-resolver-kernel';
import {
  createTerminableLocalPreviewSolverKernelV1,
  WorkshopResolverSolveCancelledError,
  type WorkshopResolverWorkerLike,
} from './wasm-resolver-kernel';
import {
  WorkshopResolverWorkerProtocolSchemaVersion,
  decodeWorkshopResolverWorkerRequestV1,
  encodeWorkshopResolverWorkerRequestV1,
  encodeWorkshopResolverWorkerResponseV1,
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
  it('round-trips only the current v1 resolver Worker envelope', () => {
    const encoded = encodeWorkshopResolverWorkerRequestV1({
      kind: 'solve',
      requestId: 1,
      input: solverInput,
    });

    expect(WorkshopResolverWorkerProtocolSchemaVersion).toBe(1);
    expect(decodeWorkshopResolverWorkerRequestV1(encoded)).toEqual(encoded.data);
    expect(() => decodeWorkshopResolverWorkerRequestV1({
      ...encoded,
      schemaVersion: 2,
    })).toThrow();
    expect(() => decodeWorkshopResolverWorkerRequestV1({
      ...encoded,
      schemaVersion: 99,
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

    const failedFirst = directBrowserLocalPreviewSolverKernelV1.solve(solverInput);
    const failedSecond = directBrowserLocalPreviewSolverKernelV1.solve(solverInput);
    expect(resolverWasm.initialize).toHaveBeenCalledTimes(1);

    rejectFirstInitialization(new Error('WASM initialization failed'));
    await expect(failedFirst).rejects.toMatchObject({
      stage: 'wasm-initialization',
    });
    await expect(failedSecond).rejects.toMatchObject({
      stage: 'wasm-initialization',
    });

    await expect(directBrowserLocalPreviewSolverKernelV1.solve(solverInput))
      .resolves.toEqual({ status: 'resolved' });
    await expect(directBrowserLocalPreviewSolverKernelV1.solve(solverInput))
      .resolves.toEqual({ status: 'resolved' });

    expect(resolverWasm.initialize).toHaveBeenCalledTimes(2);
    expect(resolverWasm.solveJson).toHaveBeenCalledTimes(2);
    expect(directBrowserLocalPreviewSolverKernelV1.memoryByteLength())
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
        typeof decodeWorkshopResolverWorkerRequestV1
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
        this.requests.push(decodeWorkshopResolverWorkerRequestV1(message));
      }

      terminate(): void {
        this.terminated = true;
      }

      resolveLatest(output: unknown): void {
        const request = this.requests.at(-1);
        if (!request) throw new TypeError('Expected resolver request');
        const event = new MessageEvent('message', {
          data: encodeWorkshopResolverWorkerResponseV1({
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
