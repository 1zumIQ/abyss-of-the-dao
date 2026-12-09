import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import {
  projectWorkshopWorkerException,
  restoreWorkshopWorkerException,
  workshopWorkerExceptionSchema,
} from './worker-exception';

/** The documented count bound of causes beyond the carried ones. */
const COUNTED_CAUSE_LIMIT = 64;

type Link =
  | Readonly<{ kind: 'error'; name: string; message: string; stack: string | null }>
  | Readonly<{ kind: 'hostile-error' }>
  | Readonly<{ kind: 'object' }>
  | Readonly<{ kind: 'hostile-proxy' }>
  | Readonly<{ kind: 'primitive'; value: string | number | boolean | null }>;

/** Text around the reported-failure bounds, where truncation markers appear. */
const text = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.integer({ min: REPORTED_FAILURE_LIMITS.textLength - 2, max: REPORTED_FAILURE_LIMITS.textLength + 80 })
    .map((length) => 'm'.repeat(length)),
);
const name = fc.oneof(
  fc.string({ maxLength: 24 }),
  fc.integer({ min: 250, max: 320 }).map((length) => 'N'.repeat(length)),
);

const chainLink: fc.Arbitrary<Link> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant('error' as const), name, message: text, stack: fc.option(text, { nil: null }) }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'hostile-error' as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'object' as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'hostile-proxy' as const }) },
);
const lastLink: fc.Arbitrary<Link> = fc.oneof(
  chainLink,
  fc.record({
    kind: fc.constant('primitive' as const),
    value: fc.oneof(fc.string({ maxLength: 20 }), fc.double(), fc.boolean(), fc.constant(null)),
  }),
);

type ChainInput = Readonly<{
  top: Readonly<{ name: string; message: string; stack: string | null }>;
  links: readonly Link[];
  cycleTo: number | null;
}>;

const chain: fc.Arbitrary<ChainInput> = fc.record({
  top: fc.record({ name, message: text, stack: fc.option(text, { nil: null }) }),
  links: fc.tuple(fc.array(chainLink, { maxLength: 80 }), fc.option(lastLink, { nil: undefined }))
    .map(([links, last]) => (last === undefined ? links : [...links, last])),
  /** Index the final link's cause points back to, closing a cycle. */
  cycleTo: fc.option(fc.nat(), { nil: null }),
});

function build(link: Link): unknown {
  switch (link.kind) {
    case 'error': {
      const error = new Error(link.message);
      Object.defineProperty(error, 'name', { value: link.name, configurable: true, writable: true });
      Object.defineProperty(error, 'stack', { value: link.stack ?? undefined, configurable: true, writable: true });
      return error;
    }
    case 'hostile-error': {
      const error = new Error('hostile');
      for (const key of ['name', 'message', 'stack']) {
        Object.defineProperty(error, key, { get() { throw new Error('accessor'); }, configurable: true });
      }
      return error;
    }
    case 'object': return { secret: 'user content' };
    case 'hostile-proxy': return new Proxy({}, {
      getPrototypeOf() { throw new Error('prototype'); },
      getOwnPropertyDescriptor() { throw new Error('descriptor'); },
    });
    case 'primitive': return link.value;
  }
}

function setCause(target: unknown, cause: unknown): boolean {
  if ((typeof target !== 'object' || target === null) || Object.isFrozen(target)) return false;
  try {
    Object.defineProperty(target, 'cause', { value: cause, configurable: true, writable: true });
    return true;
  } catch {
    return false;
  }
}

/** Builds the chain and returns the top error and how many distinct causes it reaches. */
function materialize(input: ChainInput): Readonly<{ top: Error; reachable: number }> {
  const top = build({ kind: 'error', ...input.top }) as Error;
  const values = input.links.map(build);
  let previous: unknown = top;
  let reachable = 0;
  for (const value of values) {
    // A proxy rejects defining a cause on its target only when its traps throw.
    if (!setCause(previous, value)) break;
    reachable += 1;
    previous = value;
  }
  const linked = [top, ...values.slice(0, reachable)];
  if (input.cycleTo !== null && reachable > 0) setCause(previous, linked[input.cycleTo % linked.length]);
  // A proxy whose descriptor trap throws ends the readable chain.
  const hostile = input.links.slice(0, reachable - 1).findIndex((link) => link.kind === 'hostile-proxy');
  return { top, reachable: hostile === -1 ? reachable : hostile + 1 };
}

describe('Worker exception transport', () => {
  it('projects any cause chain into a bounded, cloneable exception with a complete cause count', () => {
    fc.assert(fc.property(chain, (input) => {
      const { top, reachable } = materialize(input);
      const exception = projectWorkshopWorkerException(top);

      expect(workshopWorkerExceptionSchema.safeParse(exception).success).toBe(true);
      expect(structuredClone(exception)).toEqual(exception);
      expect(exception.causes).toHaveLength(Math.min(reachable, REPORTED_FAILURE_LIMITS.causes));
      expect(exception.omittedCauseCount).toBe(
        Math.min(Math.max(reachable - REPORTED_FAILURE_LIMITS.causes, 0), COUNTED_CAUSE_LIMIT),
      );
      // Arbitrary objects can hold user content; only their presence crosses.
      expect(JSON.stringify(exception)).not.toContain('user content');
    }), { numRuns: 150, seed: 0x5ee_c0de });
  });

  it('keeps every fact when a restored exception is forwarded across another Worker boundary', () => {
    fc.assert(fc.property(chain, (input) => {
      const exception = projectWorkshopWorkerException(materialize(input).top);
      const forwarded = projectWorkshopWorkerException(restoreWorkshopWorkerException(exception));

      expect(forwarded).toEqual(exception);
    }), { numRuns: 150, seed: 0xf0_4a4d });
  });
});
