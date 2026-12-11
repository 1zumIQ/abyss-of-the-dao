import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  isReturnedToCaller,
  markObservedEntry,
  observeAgentClass,
  observeObjectClass,
  observeWorkerHandler,
  observeWorkflowClass,
  readObservedEntry,
  type EntryObservation,
} from '@daoyuan/monitoring/entry';
import { INVOCATION_START_EVENT, readInvocationFacts, type InvocationMarker } from '@daoyuan/monitoring/invocation';

afterEach(() => vi.restoreAllMocks());

function observation() {
  const uncaught: { error: unknown; marker: InvocationMarker }[] = [];
  let installs = 0;
  const value: EntryObservation = {
    install: () => { installs += 1; },
    reportUncaught: (error, marker) => { uncaught.push({ error, marker }); },
  };
  return { value, uncaught, installs: () => installs };
}

function startRecords(log: { mock: { calls: unknown[][] } }): unknown[] {
  return log.mock.calls
    .map(([line]) => JSON.parse(String(line)) as { event?: string })
    .filter((record) => record.event === INVOCATION_START_EVENT);
}

/** Stands in for `DurableObject` from `cloudflare:workers`. */
class PlatformObject {
  constructor(readonly ctx: { id: { name?: string } }) {}
  platformMethod(): string {
    return 'platform';
  }
}

class Pointer extends PlatformObject {
  calls = 0;
  read(): number {
    this.calls += 1;
    return readInvocationFacts().sequence ?? -1;
  }
  currentOperation(): string | undefined {
    return readInvocationFacts().operation;
  }
  async readTwice(): Promise<readonly number[]> {
    return [this.read(), readInvocationFacts().sequence ?? -1];
  }
  async alarm(): Promise<void> {
    throw new RangeError('purge failed');
  }
  async advance(): Promise<void> {
    throw new RangeError('stale pointer');
  }
  check(): void {
    throw new TypeError('invalid key');
  }
}

describe('observeObjectClass', () => {
  function observedPointer() {
    const observed = observation();
    const Observed = observeObjectClass(Pointer, {
      kind: 'durable_object',
      label: 'wiki_catalog_pointer',
      platformBase: PlatformObject,
      observation: observed.value,
    });
    return { observed, pointer: new Observed({ id: { name: 'catalog' } }), Observed };
  }

  it('installs the reporter when the object is constructed', () => {
    const { observed } = observedPointer();

    expect(observed.installs()).toBe(1);
  });

  it('runs an RPC method as an invocation named after the object and method', async () => {
    const { pointer } = observedPointer();

    const operation = await pointer.currentOperation();

    expect(operation).toBe('wiki_catalog_pointer.currentOperation');
  });

  it('names an invocation from the facts its arguments carry', async () => {
    const Observed = observeObjectClass(Pointer, {
      kind: 'entrypoint',
      label: 'publication_step',
      platformBase: PlatformObject,
      observation: observation().value,
      identify: { currentOperation: ([step]) => ({ operation: String(step) }) },
    });

    const operation = await (new Observed({ id: {} }).currentOperation as (step: string) => unknown)('publication.build_artifact');

    expect(operation).toBe('publication.build_artifact');
  });

  it('keeps a call the object makes on itself inside the current invocation', async () => {
    const { pointer } = observedPointer();

    const [inner, outer] = await pointer.readTwice();

    expect(inner).toBe(outer);
  });

  it('announces an alarm and reports what it throws', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { observed, pointer } = observedPointer();

    await expect(pointer.alarm()).rejects.toBeInstanceOf(RangeError);

    expect(startRecords(log)).toMatchObject([{
      invocation: { trigger: 'alarm', operation: 'wiki_catalog_pointer.alarm', workItemId: 'catalog' },
    }]);
    expect(observed.uncaught).toMatchObject([{ marker: { trigger: 'alarm', workItemId: 'catalog' } }]);
  });

  it('keeps a synchronous method synchronous for a caller outside an invocation', () => {
    const { pointer } = observedPointer();

    const sequence = pointer.read();

    expect(typeof sequence).toBe('number');
    expect(pointer.calls).toBe(1);
  });

  it('marks entrypoint and Durable Object RPC failures as returned to their caller, and an alarm\'s not', async () => {
    const Entrypoint = observeObjectClass(Pointer, {
      kind: 'entrypoint',
      label: 'wiki_catalog_pointer_binding',
      platformBase: PlatformObject,
      observation: observation().value,
    });
    const entrypoint = new Entrypoint({ id: {} });
    const rejected = await entrypoint.advance().catch((error: unknown) => error);
    let thrown: unknown;
    try {
      entrypoint.check();
    } catch (error) {
      thrown = error;
    }
    const { pointer } = observedPointer();
    const objectRejected = await pointer.advance().catch((error: unknown) => error);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const alarmRejected = await pointer.alarm().catch((error: unknown) => error);

    expect([rejected, thrown, objectRejected, alarmRejected].map(isReturnedToCaller))
      .toEqual([true, true, true, false]);
  });

  it('leaves the platform base\'s own methods alone and keeps the class name', () => {
    const { Observed } = observedPointer();

    expect(Object.hasOwn(Observed.prototype, 'platformMethod')).toBe(false);
    expect(Observed.name).toBe('Pointer');
  });
});

describe('observeWorkflowClass', () => {
  class Workflow {
    async run(event: { instanceId: string }, _step: unknown): Promise<unknown> {
      return readInvocationFacts().executionId === event.instanceId;
    }
  }

  it('declares run itself and runs each replay as an announced invocation', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const observed = observation();
    const Observed = observeWorkflowClass(Workflow, {
      operation: 'run_wiki_generation_workflow',
      observation: observed.value,
      identify: () => ({ workItemId: 'run-1' }),
    });

    const result = await new Observed().run({ instanceId: 'instance-1' }, {});

    expect(result).toBe(true);
    expect(Object.hasOwn(Observed.prototype, 'run')).toBe(true);
    expect(startRecords(log)).toMatchObject([{
      invocation: { trigger: 'workflow', operation: 'run_wiki_generation_workflow', executionId: 'instance-1', workItemId: 'run-1' },
    }]);
    expect(observed.installs()).toBe(1);
  });
});

describe('observeAgentClass', () => {
  class Agent {
    constructor(readonly ctx: { id: { name: string } }) {}
    async alarm(): Promise<string> {
      return readInvocationFacts().operation ?? 'none';
    }
  }

  it('leaves the prototype chain to the Agents SDK and observes the alarm', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const observed = observation();
    const Observed = observeAgentClass(Agent, { alarmOperation: 'script_review_agent_alarm', observation: observed.value });

    const agent = new Observed({ id: { name: 'attempt-1' } });

    expect(Object.getPrototypeOf(agent)).toBe(Agent.prototype);
    await expect(agent.alarm()).resolves.toBe('script_review_agent_alarm');
    expect(observed.installs()).toBeGreaterThan(0);
  });
});

describe('observeWorkerHandler', () => {
  it('announces a Cron pass and reports what it throws', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const observed = observation();
    const failure = new TypeError('unknown trigger');
    const handler = observeWorkerHandler({
      scheduled: async (_controller: { cron: string }) => { throw failure; },
    }, observed.value, { scheduled: (controller) => ({ operation: controller.cron === '* * * * *' ? 'every_minute' : 'other' }) });

    await expect(handler.scheduled!({ cron: '* * * * *' })).rejects.toBe(failure);

    expect(startRecords(log)).toMatchObject([{ invocation: { trigger: 'scheduled', operation: 'every_minute' } }]);
    expect(observed.uncaught).toMatchObject([{ error: failure, marker: { operation: 'every_minute' } }]);
  });

  it('lists a fetch without a start record', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const handler = observeWorkerHandler({
      fetch: async (_request: Request) => new Response(readInvocationFacts().path),
    }, observation().value);

    const response = await handler.fetch!(new Request('https://wiki.example/en/cards?code=secret'));

    await expect(response.text()).resolves.toBe('/en/cards');
    expect(startRecords(log)).toEqual([]);
  });
});

describe('readObservedEntry', () => {
  it('reads the mark of the exported value only, not of the class it wraps', () => {
    class Raw {}
    const exported = new Proxy(Raw, {});

    markObservedEntry(exported, { kind: 'agent', name: 'Raw', sentry: true });

    expect(readObservedEntry(exported)).toEqual({ kind: 'agent', name: 'Raw', sentry: true });
    expect(readObservedEntry(Raw)).toBeUndefined();
  });
});
