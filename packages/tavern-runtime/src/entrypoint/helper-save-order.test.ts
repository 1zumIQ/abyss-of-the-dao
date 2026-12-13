import { describe, expect, it } from 'vitest';

import { createSillyTavernWorkshopAdapter } from '../adapters';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { createTavernHelperHostFixture } from './__fixtures__/tavern-helper-host';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Tavern Helper saves a character by posting the loaded card's complete
 * extensions, Regex and scripts included, to `/api/characters/edit`. The
 * owner's character writers must not confirm a write that a Helper save in
 * flight can still replace (#883).
 */
describe('Workshop Tavern character writes and Tavern Helper saves', () => {
  const scriptId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const script = {
    type: 'script',
    enabled: false,
    name: 'Player notes',
    id: scriptId,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: { mood: 'calm' },
    export_with: { data: true, button: true },
  };
  const regexId = '123e4567-e89b-42d3-a456-426614174000';
  const regex = {
    id: regexId,
    scriptName: 'Managed Regex',
    enabled: true,
    findRegex: '/\\[MARKER\\]/gu',
    replaceString: 'marker',
    trimStrings: [],
    source: { userInput: false, aiOutput: true, slashCommand: false, worldInfo: false, reasoning: false },
    destination: { display: true, prompt: false },
    runOnEdit: false,
    substituteRegex: 0 as const,
    minDepth: null,
    maxDepth: null,
  };

  function ownerOn() {
    const host = createTavernHelperHostFixture({ tavernHelper: { scripts: [script], variables: { affection: 3 } } });
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window));
    const writeRegex = async () => {
      const captured = await runPromise(adapter.captureCharacterRegexes());
      return runPromise(adapter.mutateCharacterRegexes({
        target: captured.target,
        expectedRawRegexes: captured.rawRegexes,
        removals: [],
        updates: [{ kind: 'content', expected: null, regex, preserveUnknownFields: false }],
        managedOrderIds: [regexId],
      }));
    };
    const enableScript = async () => {
      const captured = (await runPromise(adapter.captureCharacterScripts()))!;
      return runPromise(adapter.mutateCharacterScripts({
        target: captured.target,
        expectedRawTrees: captured.rawTrees,
        removals: [],
        updates: [{ kind: 'enabled', id: scriptId, enabled: true }],
      }));
    };
    const stored = () => host.server.read().data.extensions;
    return { host, writeRegex, enableScript, stored };
  }

  /** The owner's refusal before anything was submitted, as the adapter reports it. */
  const refusedBeforeSubmission = { name: 'WorkshopTavernMutationConflictError', conflict: 'cache-diverged' };

  it('refuses a Regex write while a Helper save of the card is in flight, then writes once it settles', async () => {
    const { host, writeRegex, stored } = ownerOn();
    const release = host.helper.holdSaves();
    const held = host.helper.nextHeldSave();
    host.helper.replaceScriptData(scriptId, { mood: 'cheerful' });
    await held;

    await expect(writeRegex()).rejects.toMatchObject(refusedBeforeSubmission);
    expect(host.merges).toEqual([]);
    release();
    await host.helper.settle();

    await writeRegex();
    await host.helper.settle();
    expect(stored().regex_scripts).toEqual([expect.objectContaining({ id: regexId })]);
    expect(stored().tavern_helper).toEqual({ scripts: [{ ...script, data: { mood: 'cheerful' } }], variables: { affection: 3 } });
  });

  it('refuses a script write while Helper is saving a character variable', async () => {
    const { host, enableScript, stored } = ownerOn();
    const release = host.helper.holdSaves();
    const held = host.helper.nextHeldSave();
    host.helper.replaceCharacterVariables({ affection: 4 });
    await held;

    await expect(enableScript()).rejects.toMatchObject(refusedBeforeSubmission);
    expect(host.merges).toEqual([]);
    release();
    await host.helper.settle();
    expect(stored().tavern_helper).toEqual({ scripts: [script], variables: { affection: 4 } });

    await enableScript();
    await host.helper.settle();
    expect(stored().tavern_helper).toEqual({ scripts: [{ ...script, enabled: true }], variables: { affection: 4 } });
  });

  it('does not confirm a script write when Helper starts a save from the card during it', async () => {
    const { host, enableScript, stored } = ownerOn();
    let release: (() => void) | undefined;
    host.server.afterMerge = () => {
      host.server.afterMerge = null;
      release = host.helper.holdSaves();
      host.helper.replaceScriptData(scriptId, { mood: 'cheerful' });
    };

    await expect(enableScript()).rejects.toMatchObject({
      diagnostic: { field: 'character-scripts', reason: 'readback-mismatch' },
    });
    // Helper's store keeps its own collection rather than the confirmed one.
    expect(host.helper.characterTrees()).toEqual([{ ...script, data: { mood: 'cheerful' } }]);
    release?.();
    await host.helper.settle();
    expect(stored().tavern_helper).toEqual({ scripts: [{ ...script, data: { mood: 'cheerful' } }], variables: { affection: 3 } });
  });

  it('accepts a Helper save that reached storage before the Regex write', async () => {
    const { host, writeRegex, stored } = ownerOn();
    // Helper's save reaches storage after the owner admitted the write, before its merge.
    const { fetch } = host.window;
    let saved = false;
    host.window.fetch = (async (pathname: string, request: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes' && !saved) {
        saved = true;
        host.helper.replaceScriptData(scriptId, { mood: 'cheerful' });
        await host.helper.settle();
      }
      return fetch(pathname, request);
    }) as typeof fetch;

    await writeRegex();
    await host.helper.settle();
    expect(stored().regex_scripts).toEqual([expect.objectContaining({ id: regexId })]);
    expect(stored().tavern_helper).toEqual({ scripts: [{ ...script, data: { mood: 'cheerful' } }], variables: { affection: 3 } });
  });
});
