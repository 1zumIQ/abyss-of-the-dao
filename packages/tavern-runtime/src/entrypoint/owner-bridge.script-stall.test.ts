import { beforeEach, describe, expect, it } from 'vitest';

import { createSillyTavernWorkshopAdapter, WorkshopTavernMutationConflictError } from '../adapters';
import { createApplyWriter } from '../controller/apply-writer';
import { createObservedTimers, type ObservedTimers } from '../host-operations/__fixtures__/observed-timers';
import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS } from '../host-operations/errors';
import { readHostFailureEvidence } from '../host-operations/report';
import { createTavernHelperHostFixture } from './__fixtures__/tavern-helper-host';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * #1084: a character script write after a confirmed Regex save reached the
 * 60 s write deadline with an unknown outcome. These cases stall one step of
 * the script write at a time on an isolated host, and read only the timing
 * and state that a report or the next inspection has. #1102: once the write
 * settles, the inspection the controller asks for after an unknown script
 * outcome compares Helper's collection with the stored one, and the apply
 * that follows has Helper load the stored collection without writing it.
 */

let clock: ObservedTimers;
beforeEach(() => { clock = createObservedTimers(); });

const scriptId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
const stored = {
  type: 'script',
  enabled: true,
  name: 'Player notes',
  id: scriptId,
  content: 'console.info("notes");',
  info: '',
  button: { enabled: true, buttons: [] },
  data: { notes: [] },
  export_with: { data: true, button: true },
};

type Gate = Readonly<{ reached: Promise<void>; release: () => void }>;

function gate(): Gate & Readonly<{ open: Promise<void>; arrive: () => void }> {
  let arrive!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => { arrive = resolve; });
  const open = new Promise<void>((resolve) => { release = resolve; });
  return { reached, release, open, arrive };
}

function scriptHost() {
  const host = createTavernHelperHostFixture({ tavernHelper: { scripts: [stored], variables: {} } });
  const page = host.window as unknown as { fetch: (path: string, request: RequestInit) => Promise<unknown> };
  const serve = page.fetch;
  let beforeServe: ((path: string) => Promise<void>) | undefined;
  page.fetch = async (path, request) => {
    await beforeServe?.(path);
    return serve(path, request);
  };
  const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, undefined, { timers: clock.port });
  const adapter = createSillyTavernWorkshopAdapter(bridge, { timers: clock.port });

  /** Holds the `nth` request (from 1) to `pathname` until released; the host answers it then. */
  function holdRequest(pathname: string, nth: number): Gate {
    const held = gate();
    let seen = 0;
    beforeServe = async (path) => {
      if (path !== pathname || ++seen !== nth) return;
      held.arrive();
      await held.open;
    };
    return held;
  }

  /** Holds SillyTavern's reload of the confirmed card into its memory. */
  function holdCardReload(): Gate {
    const held = gate();
    const reload = host.context.getOneCharacter.getMockImplementation()!;
    host.context.getOneCharacter.mockImplementationOnce(async (avatar: string) => {
      held.arrive();
      await held.open;
      return reload(avatar);
    });
    return held;
  }

  async function startWrite() {
    const capture = (await runPromise(adapter.captureCharacterScripts()))!;
    const writer = createApplyWriter(() => true, clock.port);
    let ownerWrite!: Promise<void>;
    // As the controller does: the writer's guard goes with the mutation.
    const failure = runPromise(writer.write('character-scripts', (assertCanSubmit) => fromAsync(() => {
      ownerWrite = runPromise(adapter.mutateCharacterScripts({
        target: capture.target,
        expectedRawTrees: capture.rawTrees,
        removals: [],
        updates: [{ kind: 'enabled', id: scriptId, enabled: false }],
      }, assertCanSubmit));
      return ownerWrite;
    }))).then(() => null, (error: unknown) => error);
    return { writer, failure, ownerWrite: () => ownerWrite };
  }

  const durableEnabled = () => (
    host.server.read().data.extensions.tavern_helper as { scripts: { enabled: boolean }[] }
  ).scripts[0]!.enabled;

  /** The inspection after an unknown script outcome, then the apply's unchanged script write. */
  async function recoverActivation() {
    const capture = (await runPromise(adapter.captureCharacterScripts({ compareActive: true })))!;
    const writer = createApplyWriter(() => true, clock.port);
    const failure = await runPromise(writer.write('character-scripts', (assertCanSubmit) => adapter.mutateCharacterScripts({
      target: capture.target, expectedRawTrees: capture.rawTrees, removals: [], updates: [],
    }, assertCanSubmit))).then(() => null, (error: unknown) => error);
    return { capture, writer, failure };
  }

  return { host, adapter, holdRequest, holdCardReload, startWrite, durableEnabled, recoverActivation };
}

/**
 * A call that outlives the write deadline stops at the writer's guard before
 * Helper activation. Persistence holds the target while Helper still runs the
 * original collection, and a capture that reads only persistence cannot show
 * that the running scripts differ from the stored ones.
 */
async function expectLateActivationRefused(
  stall: ReturnType<typeof scriptHost>,
  writer: ReturnType<typeof createApplyWriter>,
  ownerWrite: Promise<void>,
) {
  const { host, adapter, durableEnabled } = stall;
  const late = await ownerWrite.then(() => null, (error: unknown) => error);
  expect(late).toMatchObject({
    submission: 'unknown',
    diagnostic: { reason: 'unexpected-error', stage: 'apply-write', field: 'character-scripts' },
  });
  expect((late as Error).cause).toEqual(new TypeError('Host write deadline expired before submission'));
  // The recorded outcome stays unknown; only a durable comparison confirms it.
  expect(writer.state.writes).toMatchObject([{ outcome: 'unknown' }]);

  expect(host.merges).toHaveLength(1);
  expect(durableEnabled()).toBe(false);
  expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
    rawTrees: [{ id: scriptId, enabled: false }],
  });
}

/**
 * SillyTavern loaded the stored card, so only Helper differs. The inspection
 * names it, and the unchanged script write has Helper load the stored
 * collection without a second submission; Helper then matches.
 */
async function expectActivationRecovered(stall: ReturnType<typeof scriptHost>) {
  const { host, adapter, recoverActivation, durableEnabled } = stall;
  const { capture, writer, failure } = await recoverActivation();
  expect(capture).toMatchObject({ rawTrees: [{ enabled: false }], synchronized: true, activeMatchesStored: false });

  expect(failure).toBeNull();
  expect(writer.state.writes).toMatchObject([{ target: 'character-scripts', outcome: 'confirmed' }]);
  expect(host.merges).toHaveLength(1);
  expect(host.helper.runningScripts()).toEqual([]);
  await host.helper.settle();
  host.editor.nativeSave();
  expect(durableEnabled()).toBe(false);
  await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
    .toMatchObject({ activeMatchesStored: true });
}

describe('character script write stalls (#1084)', () => {
  it('names a stalled pre-read and releases the writer: nothing was submitted', async () => {
    const { host, holdRequest, startWrite, durableEnabled } = scriptHost();
    // The capture is the first character read; the write's pre-read is the second.
    const preRead = holdRequest('/api/characters/get', 2);
    const { writer, failure } = await startWrite();
    await preRead.reached;

    clock.advance(HOST_READ_TIMEOUT_MS);
    const error = await failure;

    expect(error).toMatchObject({ submission: 'not-submitted', diagnostic: { reason: 'host-operation-timeout' } });
    expect(readHostFailureEvidence(error)).toMatchObject({ hostOperation: 'readPersistedCharacter' });
    expect(writer.state.writes).toEqual([
      { target: 'character-scripts', outcome: 'not-submitted', elapsedMs: HOST_READ_TIMEOUT_MS },
    ]);
    expect(writer.state.pendingWrite).toBeUndefined();
    expect(host.merges).toEqual([]);
    preRead.release();
    expect(durableEnabled()).toBe(true);
  });

  it('names a stalled durable readback before the write deadline, with the target already stored', async () => {
    const { host, adapter, holdRequest, startWrite, durableEnabled, recoverActivation } = scriptHost();
    const readback = holdRequest('/api/characters/get', 3);
    const { writer, failure } = await startWrite();
    await readback.reached;

    clock.advance(HOST_READ_TIMEOUT_MS);
    const error = await failure;

    // The read deadline ends this wait 30 s before the write deadline would.
    expect(error).toMatchObject({ submission: 'unknown', diagnostic: { reason: 'host-operation-timeout' } });
    expect(readHostFailureEvidence(error)).toMatchObject({ hostOperation: 'readPersistedCharacter' });
    expect(writer.state.writes).toEqual([
      { target: 'character-scripts', outcome: 'unknown', elapsedMs: HOST_READ_TIMEOUT_MS },
    ]);
    expect(writer.state.pendingWrite).toBeUndefined();
    expect(host.merges).toHaveLength(1);
    // Persisted, but neither loaded into SillyTavern nor handed to Helper.
    expect(durableEnabled()).toBe(false);
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
    readback.release();
    // The next inspection reads persistence, so it sees what took effect.
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      rawTrees: [{ id: scriptId, enabled: false }],
    });
    // SillyTavern's card still holds the earlier collection, which an unsaved
    // edit would look like too: recovery refuses before Helper changes.
    const recovery = await recoverActivation();
    expect(recovery.capture).toMatchObject({ synchronized: false, activeMatchesStored: false });
    expect(recovery.failure).toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(recovery.failure).toMatchObject({ conflict: 'cache-diverged' });
    expect(host.merges).toHaveLength(1);
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
  });

  it.each([
    ['submission', (stall: ReturnType<typeof scriptHost>) => stall.holdRequest('/api/characters/merge-attributes', 1)],
    ['card reload', (stall: ReturnType<typeof scriptHost>) => stall.holdCardReload()],
  ] as const)('holds the writer past the write deadline while the %s is outstanding, then refuses activation', async (step, hold) => {
    const stall = scriptHost();
    const { host, startWrite, durableEnabled } = stall;
    const held = hold(stall);
    const { writer, failure, ownerWrite } = await startWrite();
    await held.reached;

    clock.advance(HOST_WRITE_TIMEOUT_MS);
    const error = await failure;

    // Only the write deadline bounds these steps, so its failure is all a
    // report has: the target and the elapsed time, but not the step.
    expect(error).toMatchObject({ reason: 'host-operation-timeout' });
    const evidence = readHostFailureEvidence(error);
    expect(evidence).toMatchObject({
      writeTarget: 'character-scripts', timeoutMs: HOST_WRITE_TIMEOUT_MS, elapsedMs: HOST_WRITE_TIMEOUT_MS, timerLagMs: 0,
    });
    expect(evidence).not.toHaveProperty('hostOperation');
    expect(writer.state.writes).toEqual([
      { target: 'character-scripts', outcome: 'unknown', elapsedMs: HOST_WRITE_TIMEOUT_MS },
    ]);
    // The fence holds while the host call can still take effect.
    expect(writer.state.pendingWrite).toBeDefined();
    await expect(runPromise(writer.write('character-scripts', () => fromAsync(async () => undefined)))).rejects.toBeInstanceOf(TypeError);
    // A held submission has not reached the server yet; a held reload follows a stored one.
    expect(host.merges).toHaveLength(step === 'submission' ? 0 : 1);
    expect(durableEnabled()).toBe(step === 'submission');

    held.release();
    await writer.state.pendingWrite;
    await expectLateActivationRefused(stall, writer, ownerWrite());
    await expectActivationRecovered(stall);
  });

  it('lets the write deadline expire during a durable readback that started late', async () => {
    const stall = scriptHost();
    const { host, holdRequest, startWrite, durableEnabled } = stall;
    const submission = holdRequest('/api/characters/merge-attributes', 1);
    const { writer, failure, ownerWrite } = await startWrite();
    await submission.reached;
    const submissionMs = 35_000;
    clock.advance(submissionMs);
    // The capture and the pre-read came before the submission; the readback is next.
    const readback = holdRequest('/api/characters/get', 1);
    submission.release();
    await readback.reached;
    expect(host.merges).toHaveLength(1);

    // The readback's own 30 s deadline still has 5 s left.
    clock.advance(HOST_WRITE_TIMEOUT_MS - submissionMs);
    const error = await failure;

    expect(error).toMatchObject({ reason: 'host-operation-timeout' });
    const evidence = readHostFailureEvidence(error);
    expect(evidence).toMatchObject({
      writeTarget: 'character-scripts', timeoutMs: HOST_WRITE_TIMEOUT_MS, elapsedMs: HOST_WRITE_TIMEOUT_MS,
    });
    expect(evidence).not.toHaveProperty('hostOperation');
    expect(writer.state.writes).toEqual([
      { target: 'character-scripts', outcome: 'unknown', elapsedMs: HOST_WRITE_TIMEOUT_MS },
    ]);
    expect(writer.state.pendingWrite).toBeDefined();
    expect(durableEnabled()).toBe(false);

    readback.release();
    await writer.state.pendingWrite;
    await expectLateActivationRefused(stall, writer, ownerWrite());
    await expectActivationRecovered(stall);
  });

  it('keeps the original collection when a submission outstanding at the deadline later fails', async () => {
    const stall = scriptHost();
    const { host, adapter, startWrite, durableEnabled } = stall;
    host.server.nextMerge = 'http-error';
    const held = stall.holdRequest('/api/characters/merge-attributes', 1);
    const { writer, failure, ownerWrite } = await startWrite();
    await held.reached;
    clock.advance(HOST_WRITE_TIMEOUT_MS);
    expect(await failure).toMatchObject({ reason: 'host-operation-timeout' });

    held.release();
    await writer.state.pendingWrite;
    await expect(ownerWrite()).rejects.toMatchObject({ diagnostic: { reason: 'host-http-error' } });
    expect(writer.state.writes).toMatchObject([{ outcome: 'unknown' }]);
    expect(durableEnabled()).toBe(true);
    expect(host.helper.runningScripts()).toEqual([{ id: scriptId, content: stored.content }]);
    await expect(runPromise(adapter.captureCharacterScripts())).resolves.toMatchObject({
      rawTrees: [{ id: scriptId, enabled: true }],
    });
    // Nothing was stored, so Helper still runs what persistence holds.
    await expect(runPromise(adapter.captureCharacterScripts({ compareActive: true }))).resolves
      .toMatchObject({ activeMatchesStored: true });
  });
});
