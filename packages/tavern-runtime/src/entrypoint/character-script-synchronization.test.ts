import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { describe, expect, it } from 'vitest';

import { createSillyTavernWorkshopAdapter } from '../adapters';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { sameCharacterScriptsIgnoringRuntimeState } from './owner-host';
import {
  createTavernHelperHostFixture,
  type TavernHelperHostFixtureOptions,
} from './__fixtures__/tavern-helper-host';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * The owner compares the scripts SillyTavern loaded for the current card with
 * the stored card before Workshop may change them, and reports the result as
 * counts and difference classes.
 */
describe('Workshop Tavern character script synchronization', () => {
  const id = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5e';
  const otherId = '9a0c3d5e-7f1b-4d2a-8c3e-5f7a9b1c3d5f';
  const script = (scriptId: string, fields: Record<string, unknown> = {}) => ({
    type: 'script',
    enabled: true,
    name: 'Player notes',
    id: scriptId,
    content: 'console.info("notes");',
    info: '',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true },
    ...fields,
  });

  function hostWith(scripts: readonly unknown[], options: TavernHelperHostFixtureOptions = {}) {
    const host = createTavernHelperHostFixture({ tavernHelper: { scripts }, ...options });
    const adapter = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window));
    const capture = async () => {
      const captured = await runPromise(adapter.captureCharacterScripts());
      if (captured === null) throw new TypeError('Expected a script capture');
      return captured;
    };
    /** SillyTavern's loaded card, as the page holds it. */
    const loadedCard = () => host.context.characters[0] as unknown as {
      data: { extensions: { tavern_helper: { scripts: Record<string, unknown>[] } } };
    };
    return { host, capture, loadedCard };
  }

  it.each([
    ['an undefined value', { tick: 1, pending: undefined }],
    ['a non-finite number', { tick: 1, ratio: Number.NaN }],
  ])('does not read %s a running script keeps as an unsaved edit', async (_case, data) => {
    const { host, capture } = hostWith([script(id)]);
    // Helper saves the value; the stored card holds its JSON form.
    host.helper.replaceScriptData(id, data);
    await host.helper.settle();

    await expect(capture()).resolves.toMatchObject({
      synchronized: true,
      synchronization: { loaded: 'compared', differingItemCount: 0, differences: [] },
    });
  });

  it('ignores runtime state Helper is still saving for a script beyond Workshop\'s observation limits', async () => {
    const content = `/*${'x'.repeat(WORKSHOP_CONTENT_LIMITS.text)}*/`;
    const { host, capture } = hostWith([script(id, { content })]);
    const release = host.helper.holdSaves();
    try {
      const held = host.helper.nextHeldSave();
      host.helper.replaceScriptData(id, { tick: 1 });
      await held;
      await expect(capture()).resolves.toMatchObject({ synchronized: true, unusableItems: [{ position: 1 }] });
    } finally { release(); await host.helper.settle(); }
  });

  it('compares a script beyond the observation limits without its runtime state, but with its code and switch', () => {
    const content = `/*${'x'.repeat(WORKSHOP_CONTENT_LIMITS.text)}*/`;
    const captured = [script(id, { content })];
    const same = (fields: Record<string, unknown>) => (
      sameCharacterScriptsIgnoringRuntimeState([script(id, { content, ...fields })], captured)
    );
    expect(same({ data: { tick: 1 }, info: 'started', button: { enabled: true, buttons: [{ name: 'Open', visible: true }] } })).toBe(true);
    expect(same({ content: `${content} ` })).toBe(false);
    expect(same({ enabled: false })).toBe(false);
    expect(same({ button: { enabled: false, buttons: [] } })).toBe(false);
  });

  it('reports a switch Helper has not saved yet as its only difference', async () => {
    const { host, capture } = hostWith([script(id), script(otherId)]);
    const release = host.helper.holdSaves();
    try {
      const held = host.helper.nextHeldSave();
      host.helper.setEnabled(otherId, false);
      await held;
      await expect(capture()).resolves.toMatchObject({
        synchronized: false,
        rawTrees: [script(id), script(otherId)],
        synchronization: {
          loaded: 'compared', storedItemCount: 2, loadedItemCount: 2, differingItemCount: 1, differences: ['enabled'],
        },
      });
    } finally { release(); await host.helper.settle(); }
  });

  const folder = (scripts: readonly unknown[]) => ({
    type: 'folder', enabled: true, name: 'Tools', id: 'tools', icon: 'fa-solid fa-folder', color: '#e18a24', scripts,
  });
  it.each([
    ['an added script', (scripts: unknown[]) => { scripts.push(script('added')); }, 1, ['item-count', 'item-identity']],
    ['reordered scripts', (scripts: unknown[]) => { scripts.reverse(); }, 0, ['item-order']],
    ['a script under another ID', (scripts: Record<string, unknown>[]) => { scripts[0]!.id = 'rewritten'; }, 2, ['item-identity']],
    ['a renamed script', (scripts: Record<string, unknown>[]) => { scripts[0]!.name = 'Renamed'; }, 1, ['name']],
    ['edited code', (scripts: Record<string, unknown>[]) => { scripts[0]!.content = 'void 0;'; }, 1, ['content']],
    ['a button switch', (scripts: Record<string, unknown>[]) => { scripts[0]!.button = { enabled: false, buttons: [] }; }, 1, ['button-enabled']],
    ['an export choice', (scripts: Record<string, unknown>[]) => { scripts[0]!.export_with = { data: false, button: true }; }, 1, ['export-with']],
    ['a script Helper rejects', (scripts: Record<string, unknown>[]) => { scripts[0]!.enabled = 'yes'; }, 1, ['item-unparseable']],
    ['a changed folder member', (scripts: Record<string, unknown>[]) => {
      (scripts[1]!.scripts as Record<string, unknown>[])[0]!.enabled = false;
    }, 1, ['enabled']],
    ['a script moved out of its folder', (scripts: Record<string, unknown>[]) => {
      scripts[1]!.scripts = [];
      scripts.push(script(otherId));
    }, 2, ['item-count', 'item-identity', 'folder-members']],
  ])('classifies %s in the loaded card', async (_case, edit, differingItemCount, differences) => {
    const { capture, loadedCard } = hostWith([script(id), folder([script(otherId)])]);
    edit(loadedCard().data.extensions.tavern_helper.scripts);

    await expect(capture()).resolves.toMatchObject({
      synchronized: false,
      synchronization: { loaded: 'compared', differingItemCount, differences },
    });
  });

  it.each([
    ['missing', 'a lazily loaded card', () => ({
      shallow: true, name: 'Character', avatar: 'character-avatar.png', data: { extensions: { fav: false, world: '' } },
    })],
    ['invalid', 'a field Helper cannot load', () => ({
      name: 'Character', avatar: 'character-avatar.png', data: { extensions: { world: '', tavern_helper: { scripts: 'none' } } },
    })],
  ])('refuses %s loaded state from %s without comparing it', async (loaded, _case, card) => {
    const { host, capture } = hostWith([script(id)]);
    host.context.characters[0] = card() as never;

    const captured = await capture();
    expect(captured).toMatchObject({ synchronized: false, rawTrees: [script(id)] });
    expect(captured.synchronization).toEqual({ loaded, storedItemCount: 1, helperSavesCurrentCard: true });
  });

  it('keeps a lazily loaded card with no stored scripts synchronized', async () => {
    const { host, capture } = hostWith([]);
    host.context.characters[0] = {
      shallow: true, name: 'Character', avatar: 'character-avatar.png', data: { extensions: { fav: false, world: '' } },
    } as never;

    await expect(capture()).resolves.toMatchObject({
      synchronized: true,
      synchronization: { loaded: 'compared', storedItemCount: 0, loadedItemCount: 0, differences: [] },
    });
  });

  it.each([
    ['4.10.0', 'character-avatar.png', false],
    ['4.10.0', 'Character.png', true],
    ['4.11.3', 'character-avatar.png', true],
  ])('names a Helper %s that saves card %s elsewhere', async (helperVersion, avatar, savesCurrentCard) => {
    // The card's display name is "Character".
    const { host, capture } = hostWith([script(id)], { helperVersion, avatar });
    host.helper.setEnabled(id, false);
    await host.helper.settle();

    await expect(capture()).resolves.toMatchObject({
      synchronized: savesCurrentCard,
      synchronization: {
        differences: savesCurrentCard ? [] : ['enabled'],
        helperSavesCurrentCard: savesCurrentCard,
      },
    });
  });

  it('describes differences without script source, names or IDs', async () => {
    const { capture, loadedCard } = hostWith([script('distinct-id-5521', {
      name: 'Distinct name 7731', content: 'distinctSourceMarker();',
    })]);
    Object.assign(loadedCard().data.extensions.tavern_helper.scripts[0]!, {
      name: 'Distinct rename 2209', content: 'distinctEditMarker();',
    });

    const { synchronization } = await capture();
    expect(synchronization).toMatchObject({ differences: ['name', 'content'] });
    for (const value of ['distinct-id-5521', 'Distinct name 7731', 'distinctSourceMarker', 'Distinct rename 2209', 'distinctEditMarker']) {
      expect(JSON.stringify(synchronization)).not.toContain(value);
    }
  });
});
