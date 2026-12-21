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
        capture: captured,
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

  it('keeps a Helper startup save that posts the old Regexes during the native reload', async () => {
    const { host, writeRegex, stored } = ownerOn();
    const refresh = host.context.getOneCharacter.getMockImplementation()!;
    host.context.getOneCharacter.mockImplementationOnce(async avatar => {
      host.helper.replaceCharacterVariables({ affection: 7 });
      await host.helper.settle();
      await refresh(avatar);
    });

    await writeRegex();
    expect(stored().regex_scripts).toEqual([expect.objectContaining({ id: regexId })]);
    expect(stored().tavern_helper).toMatchObject({ variables: { affection: 7 } });
    expect(host.context.characters[0]!.data.extensions).toEqual(stored());
  });

  it('does not replay a Regex merge over a different local Regex saved with Helper data', async () => {
    const { host, writeRegex, stored } = ownerOn();
    const local = { id: regexId, scriptName: 'Player edit' };
    host.server.afterMerge = () => {
      host.context.characters[0]!.data.extensions.regex_scripts = [local];
      host.helper.replaceCharacterVariables({ affection: 7 });
    };

    await expect(writeRegex()).rejects.toMatchObject({ diagnostic: { reason: 'readback-mismatch' } });
    await host.helper.settle();
    expect(host.merges).toHaveLength(1);
    expect(stored().regex_scripts).toEqual([local]);
    expect(stored().tavern_helper).toMatchObject({ variables: { affection: 7 } });
  });

  it('keeps the player edit submitted while the recovery merge is in flight', async () => {
    const { host, writeRegex, stored } = ownerOn();
    const local = { id: regexId, scriptName: 'Player edit' };
    host.server.afterMerge = () => {
      host.server.afterMerge = null;
      host.helper.replaceCharacterVariables({ affection: 7 });
    };
    const { fetch } = host.window;
    let merges = 0;
    host.window.fetch = async (...args) => {
      if (args[0] === '/api/characters/merge-attributes' && ++merges === 2) {
        host.context.characters[0]!.data.extensions.regex_scripts = [local];
        host.helper.replaceCharacterVariables({ affection: 8 });
        await Promise.resolve();
      }
      return fetch(...args);
    };

    await expect(writeRegex()).rejects.toMatchObject({ diagnostic: { reason: 'readback-mismatch' } });
    await host.helper.settle();
    expect(stored().regex_scripts).toEqual([local]);
    expect(stored().tavern_helper).toMatchObject({ variables: { affection: 8 } });
  });

  it('blocks admission when a later edit restores the loaded value while an older request is held', async () => {
    const { host, writeRegex, stored } = ownerOn();
    let notify!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { notify = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    host.server.beforeEdit = () => {
      host.server.beforeEdit = null;
      notify();
      return held;
    };
    host.helper.replaceCharacterVariables({ affection: 5 });
    await started;
    host.helper.replaceCharacterVariables({ affection: 3 });
    await Promise.resolve();

    try {
      await expect(writeRegex()).rejects.toMatchObject(refusedBeforeSubmission);
      expect(host.merges).toHaveLength(0);
    } finally {
      release();
      await host.helper.settle();
    }
    await writeRegex();
    expect(stored().tavern_helper).toMatchObject({ variables: { affection: 3 } });
    expect(stored().regex_scripts).toEqual([expect.objectContaining({ id: regexId })]);
  });

  it('does not retry or confirm a merge after an unconfirmed Helper save', async () => {
    const { host, writeRegex } = ownerOn();
    host.server.afterMerge = () => {
      host.server.failEdit = true;
      host.helper.replaceCharacterVariables({ affection: 7 });
    };
    await expect(writeRegex()).rejects.toMatchObject({ diagnostic: { reason: 'readback-mismatch' } });
    expect(host.merges).toHaveLength(1);
  });

  it.each(['startup', 'same-script', 'authored', 'form', 'refusal'])('orders native edits and shares only cumulative script saves: %s', async scenario => {
    const host = createTavernHelperHostFixture();
    const writes: string[] = [];
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    host.window.fetch = async (_url, init) => {
      const body = init!.body as FormData;
      writes.push(String(body.get('extensions')));
      if (writes.length === 1) await held;
      return new Response(String(writes.length), { status: scenario === 'refusal' && writes.length === 2 ? 500 : 200 });
    };
    createWorkshopTavernOwnerBridge(host.window);
    const save = (mood: string, started: boolean, form = false) => {
      const body = new FormData();
      body.set('avatar_url', 'Card.png');
      if (form) body.set('json_data', '{"player":"edited"}');
      body.set('extensions', JSON.stringify({ tavern_helper: { scripts: [
        { ...script, data: { mood } },
        { ...script, id: regexId, enabled: scenario === 'authored' && started, data: { started } },
      ] } }));
      return host.window.fetch('/api/characters/edit', { method: 'POST', body });
    };
    const first = save('calm', false);
    const second = save('happy', false);
    const third = save(scenario === 'same-script' ? 'edited' : 'happy', true, scenario === 'form');
    expect(writes).toHaveLength(1);
    release();
    await first;
    const responses = await Promise.all([second, third]);
    if (scenario !== 'startup' && scenario !== 'refusal') {
      expect(writes).toHaveLength(3);
      expect(writes[1]).toContain('"mood":"happy"');
      if (scenario === 'same-script') expect(writes[2]).toContain('"mood":"edited"');
      if (scenario === 'authored') expect(JSON.parse(writes[2]!).tavern_helper.scripts[1].enabled).toBe(true);
    } else {
      expect(writes).toHaveLength(2);
      expect(writes[1]).toContain('"mood":"happy"');
      expect(writes[1]).toContain('"started":true');
      expect(responses.map(response => response.ok)).toEqual([scenario !== 'refusal', scenario !== 'refusal']);
      expect(await Promise.all(responses.map(response => response.text()))).toEqual(['2', '2']);
    }
  });

  it('orders a Helper edit behind a submitted Regex merge', async () => {
    const { host, writeRegex, stored } = ownerOn();
    const { fetch } = host.window;
    let saved = false;
    host.window.fetch = (async (pathname: string, request: RequestInit) => {
      if (pathname === '/api/characters/merge-attributes' && !saved) {
        saved = true;
        host.helper.replaceScriptData(scriptId, { mood: 'cheerful' });
        await Promise.resolve();
      }
      return fetch(pathname, request);
    }) as typeof fetch;

    await writeRegex();
    await host.helper.settle();
    expect(stored().regex_scripts).toEqual([expect.objectContaining({ id: regexId })]);
    expect(stored().tavern_helper).toEqual({ scripts: [{ ...script, data: { mood: 'cheerful' } }], variables: { affection: 3 } });
  });
});
