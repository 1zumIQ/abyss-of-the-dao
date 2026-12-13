import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopTavernCharacterRegexMutation } from '../adapters';
import {
  applyPreparedMessage,
  capture,
  managedScriptIds,
  prepare,
  resetControllerFixtures,
  scriptHarness,
  scriptPlan,
  storedScripts,
} from './__fixtures__/controller';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';

beforeEach(resetControllerFixtures);

/**
 * A Tavern Helper save posts the loaded card's complete extensions, Regex
 * included. One still in flight when Workshop applies a mixed Regex and
 * script plan must not land after Workshop reports success (#883).
 */
describe('Workshop Tavern controller with a pending Tavern Helper save', () => {
  const unrelatedId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const unrelated = {
    type: 'script',
    enabled: true,
    name: 'Player notes',
    id: unrelatedId,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: { mood: 'calm' },
    export_with: { data: true, button: true },
  };

  /** Both character writers run through the real owner bridge on one modeled page. */
  function mixedHarness() {
    const fixture = scriptHarness({ tavernHelper: { scripts: [unrelated], variables: {} } });
    const { adapter, host } = fixture;
    // The modeled page holds the card at session index 0.
    adapter.sessionIndex = 0;
    const recordRegexWrite = adapter.mutateCharacterRegexes.bind(adapter);
    adapter.mutateCharacterRegexes = (
      mutation: WorkshopTavernCharacterRegexMutation,
      assertCanSubmit?: () => void,
    ) => fromAsync(async () => {
      await runPromise(adapter.scriptHost!.mutateCharacterRegexes(mutation, assertCanSubmit));
      await runPromise(recordRegexWrite(mutation));
    });
    const storedRegexes = () => host.server.read().data.extensions.regex_scripts as
      readonly Record<string, unknown>[] | undefined;
    const runningIds = () => host.helper.runningScripts().map(({ id }) => id);
    return { ...fixture, storedRegexes, runningIds };
  }

  async function prepareMixed(harness: ReturnType<typeof mixedHarness>['harness']) {
    const initial = await capture(harness);
    return prepare(harness, scriptPlan(initial.snapshotId, [{ index: 0 }], { regex: true }));
  }

  it('refuses before any write while a Helper save that predates the apply is in flight', async () => {
    const { adapter, host, harness, storedRegexes } = mixedHarness();
    const prepared = await prepareMixed(harness);
    const release = host.helper.holdSaves();
    const held = host.helper.nextHeldSave();
    host.helper.replaceScriptData(unrelatedId, { mood: 'cheerful' });
    await held;

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_helper_save_held_01'));
    const terminal = harness.emitted.at(-1);
    release();
    await host.helper.settle();

    expect(terminal).toMatchObject({
      type: 'failure',
      code: 'stale',
      partial: false,
      diagnostic: { stage: 'apply-write', field: 'regexes', reason: 'conflict-cache-diverged' },
    });
    expect(adapter.calls).not.toContain('scripts');
    expect(host.merges).toEqual([]);
    // Storage holds exactly what the refusal reported: Helper's value, no Workshop write.
    expect(storedRegexes() ?? []).toEqual([]);
    expect(storedScripts(host)).toEqual([{ ...unrelated, data: { mood: 'cheerful' } }]);
    expect(host.helper.characterTrees()).toEqual([{ ...unrelated, data: { mood: 'cheerful' } }]);
  });

  it('keeps both switches and Helper\'s value when the same save settled before the apply', async () => {
    const { host, harness, storedRegexes, runningIds } = mixedHarness();
    const prepared = await prepareMixed(harness);
    host.helper.replaceScriptData(unrelatedId, { mood: 'cheerful' });
    await host.helper.settle();

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_helper_save_settled_01'));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'result', partial: false });
    await host.helper.settle();

    expect(storedRegexes()).toEqual([expect.objectContaining({ disabled: false })]);
    const installedId = managedScriptIds[0];
    expect(storedScripts(host)).toEqual([
      { ...unrelated, data: { mood: 'cheerful' } },
      expect.objectContaining({ id: installedId, enabled: true }),
    ]);
    expect(host.helper.characterTrees()[0]).toEqual({ ...unrelated, data: { mood: 'cheerful' } });
    expect(runningIds()).toContain(installedId);
  });

  it('does not report success when a Helper save starts from the card during the Regex write', async () => {
    const { adapter, host, harness, storedRegexes } = mixedHarness();
    const prepared = await prepareMixed(harness);
    let release: (() => void) | undefined;
    host.server.afterMerge = () => {
      host.server.afterMerge = null;
      release = host.helper.holdSaves();
      host.helper.replaceScriptData(unrelatedId, { mood: 'cheerful' });
    };

    await harness.send(applyPreparedMessage(prepared.previewId, 'action_helper_save_during_01'));
    const terminal = harness.emitted.at(-1);
    release?.();
    await host.helper.settle();

    expect(terminal).toMatchObject({
      type: 'failure',
      partial: true,
      diagnostic: { stage: 'apply-write', field: 'regexes', reason: 'readback-mismatch' },
    });
    // Helper's store never received the target, so its save is what storage keeps.
    expect(adapter.calls).not.toContain('scripts');
    expect(host.merges).toHaveLength(1);
    expect(storedRegexes() ?? []).toEqual([]);
    expect(storedScripts(host)).toEqual([{ ...unrelated, data: { mood: 'cheerful' } }]);
  });
});
