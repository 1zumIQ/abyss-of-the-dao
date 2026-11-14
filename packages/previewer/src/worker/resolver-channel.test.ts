/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';

import {
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@daoyuan/previewer/domain/resolver/kernel';
import { type LocalPreviewSolverInputV1 } from '@daoyuan/previewer/domain/resolver/wire';

import {
  attachWorkshopResolverWorker,
  type WorkshopResolverWorkerHost,
} from './resolver.worker';
import {
  createTerminableLocalPreviewSolverKernelV1,
  type WorkshopResolverWorkerLike,
} from './wasm-resolver-kernel';
import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerResponse,
} from './protocol';
import {
  projectWorkshopWorkerException,
  restoreWorkshopWorkerException,
  WorkshopWorkerUncaughtError,
} from './worker-exception';

const solverInput: LocalPreviewSolverInputV1 = {
  schemaVersion: 1,
  rootRequirements: [],
  nodes: [],
  limits: { maxSolverIterations: 1, maxDurationMs: 1, cancelRequested: false },
};

type Listener = (event: Event) => void;

/**
 * The preview Worker's nested resolver Worker: both realms exchange
 * structured clones, and an error the resolver raises reaches its owner the
 * way browsers deliver it, as an ErrorEvent whose `error` is null.
 */
function createResolverChannel(kernel: LocalPreviewSolverKernelV1, options: Readonly<{
  alterRequest?: (message: unknown) => unknown;
  failReplies?: boolean;
}> = {}) {
  const ownerListeners = new Map<string, Set<Listener>>();
  const resolverListeners = new Set<(event: MessageEvent<unknown>) => void>();
  let terminated = false;
  const dispatchToOwner = (type: string, event: Event): void => {
    queueMicrotask(() => {
      if (terminated) return;
      for (const listener of ownerListeners.get(type) ?? []) listener(event);
    });
  };
  const host: WorkshopResolverWorkerHost = {
    addEventListener: (_type, listener) => { resolverListeners.add(listener); },
    removeEventListener: (_type, listener) => { resolverListeners.delete(listener); },
    postMessage(message) {
      if (options.failReplies) throw new DOMException('Reply could not be cloned', 'DataCloneError');
      dispatchToOwner('message', new MessageEvent('message', { data: structuredClone(message) }));
    },
    reportError(error) {
      dispatchToOwner('error', new ErrorEvent('error', {
        message: `Uncaught ${String(error)}`,
        filename: 'https://daoyuan.example/workshop/assets/resolver-worker-abc.js',
        lineno: 1,
        colno: 2,
      }));
    },
  };
  attachWorkshopResolverWorker(host, kernel);
  const worker: WorkshopResolverWorkerLike = {
    addEventListener(type: string, listener: Listener) {
      const listeners = ownerListeners.get(type) ?? new Set();
      listeners.add(listener);
      ownerListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: Listener) {
      ownerListeners.get(type)?.delete(listener);
    },
    postMessage(message: unknown) {
      const data = structuredClone(options.alterRequest?.(message) ?? message);
      queueMicrotask(() => {
        for (const listener of resolverListeners) listener(new MessageEvent('message', { data }));
      });
    },
    terminate() {
      terminated = true;
    },
  } as WorkshopResolverWorkerLike;
  return createTerminableLocalPreviewSolverKernelV1({ workerFactory: () => worker });
}

const resolvedKernel: LocalPreviewSolverKernelV1 = {
  solve: async () => ({ status: 'resolved' }),
  memoryByteLength: () => 65_536,
};

function failure(solve: Promise<unknown>): Promise<LocalPreviewSolverFailureError> {
  return solve.then(
    () => { throw new TypeError('Expected the solve to fail'); },
    (error: unknown) => {
      expect(error).toBeInstanceOf(LocalPreviewSolverFailureError);
      return error as LocalPreviewSolverFailureError;
    },
  );
}

describe('Local Preview nested resolver channel', () => {
  it('carries a solver failure chain across both realms, even with an uncloneable cause', async () => {
    const trap = Object.assign(new Error('unreachable executed', {
      cause: { handle: () => undefined },
    }), { name: 'RuntimeError' });
    const subject = createResolverChannel({
      solve: async () => { throw trap; },
      memoryByteLength: () => null,
    });

    const error = await failure(subject.solve(solverInput));
    expect(error).toMatchObject({
      stage: 'solver-execution',
      cause: {
        name: 'LocalPreviewSolverFailureError',
        cause: {
          name: 'RuntimeError',
          message: 'unreachable executed',
          stack: trap.stack,
          cause: { name: 'Object', message: '' },
        },
      },
    });
  });

  it('answers an addressed request the resolver Worker cannot decode', async () => {
    const subject = createResolverChannel(resolvedKernel, {
      alterRequest: (message) => {
        const envelope = message as { schemaVersion: number; data: Record<string, unknown> };
        return { ...envelope, data: { ...envelope.data, input: { schemaVersion: 99 } } };
      },
    });

    const error = await failure(subject.solve(solverInput));
    expect(error.stage).toBe('worker-communication');
    expect(error.cause).toMatchObject({
      name: 'LocalPreviewSolverFailureError',
      cause: { name: 'ZodError' },
    });
  });

  it('ends an unaddressable request and keeps its crash location through the page reply', async () => {
    const subject = createResolverChannel(resolvedKernel, {
      alterRequest: () => ({ schemaVersion: 2 }),
    });

    const error = await failure(subject.solve(solverInput));
    expect(error.stage).toBe('worker-runtime');
    expect(error.cause).toBeInstanceOf(WorkshopWorkerUncaughtError);
    expect(error.cause).toMatchObject({
      message: expect.stringContaining('LocalPreviewSolverFailureError'),
      filename: 'https://daoyuan.example/workshop/assets/resolver-worker-abc.js',
    });

    // The Preview Worker forwards this failure through its own response
    // codec before the page restores the exception for reporting.
    const response = decodeWorkshopPreviewWorkerResponse(structuredClone(
      encodeWorkshopPreviewWorkerResponse({
        kind: 'error',
        actionId: 'resolver_failure',
        sessionRevision: 1,
        failure: {
          category: 'resolver',
          code: 'RESOLVER_FAILED',
          stage: error.stage,
          exception: projectWorkshopWorkerException(error),
        },
      }),
    ));
    if (response.kind !== 'error' || response.failure.exception === undefined) {
      throw new Error('Expected a Preview Worker failure with its exception');
    }
    const pageError = restoreWorkshopWorkerException(response.failure.exception);
    expect(pageError.cause).toMatchObject({
      name: 'WorkshopWorkerUncaughtError',
      message: expect.stringContaining('LocalPreviewSolverFailureError'),
      stack: expect.stringContaining('https://daoyuan.example/workshop/assets/resolver-worker-abc.js:1:2'),
    });
  });

  it('settles the solve when the resolver Worker cannot send its reply', async () => {
    const subject = createResolverChannel(resolvedKernel, { failReplies: true });

    const error = await failure(subject.solve(solverInput));
    expect(error.stage).toBe('worker-runtime');
    expect(error.cause).toMatchObject({ message: expect.stringContaining('DataCloneError') });
  });

  it('still resolves a solve whose request and reply cross intact', async () => {
    const subject = createResolverChannel(resolvedKernel);
    await expect(subject.solve(solverInput)).resolves.toEqual({ status: 'resolved' });
    expect(subject.memoryByteLength()).toBe(65_536);
    subject.dispose?.();
  });
});
