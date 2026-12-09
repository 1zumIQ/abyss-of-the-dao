import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { createOwnerHost, type OwnerHost, SETTINGS_SAVE_DELAY_MS } from './__fixtures__/owner-host';
import { persistedWorldbookEntry, projectedWorldbookEntry } from './__fixtures__/worldbook-entry';

function holdListener(host: OwnerHost, event: string): () => void {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  host.events.on(event, () => pending);
  return release;
}

describe('owner save confirmation with earlier asynchronous host listeners', () => {
  it('confirms the persisted Worldbook while an extension is still handling its notification', async () => {
    const host = createOwnerHost();
    const before = { entries: { 1: persistedWorldbookEntry() } };
    host.server.worldbooks.set('Primary', before);
    const release = holdListener(host, 'worldinfo_updated');
    const notified = vi.fn();
    host.events.on('worldinfo_updated', notified);
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule);
    const write = bridge.createOrReplaceWorldbook as (...args: unknown[]) => Promise<unknown>;
    try {
      await expect(write('Primary', [projectedWorldbookEntry({ content: 'saved' })], {}, before)).resolves.toBe(false);
      expect(host.server.worldbooks.get('Primary')).toMatchObject({ entries: { 1: { content: 'saved' } } });
      expect(notified).not.toHaveBeenCalled();
    } finally {
      release();
    }
    await vi.waitFor(() => expect(notified).toHaveBeenCalledOnce());
  });

  it('confirms persisted character bindings while an earlier extension listener is blocked', async () => {
    const timers = createVirtualTimers();
    const host = createOwnerHost({ timers: timers.port });
    host.globals.indexedDB = new IDBFactory();
    host.globals.eventMakeFirst = host.events.makeFirst;
    host.hooks.settingsSave = 'deferred';
    const release = holdListener(host, 'settings_updated');
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, async () => ({
      ...await host.loadWorldInfoModule(), world_info: {},
    }), { timers: timers.port });
    const rebind = bridge.rebindWorkshopCharacterWorldbooks as (...args: unknown[]) => Promise<void>;
    try {
      const finished = vi.fn();
      const saving = rebind('character.png', host.page.bindings, { primary: 'Primary', additional: ['Managed'] }).then(finished);
      await vi.waitFor(() => expect(host.writesOf('saveSettingsDebounced')).toHaveLength(1));
      // Only advance to the native save, well before the final read at the deadline.
      timers.advance(SETTINGS_SAVE_DELAY_MS);
      await saving;
      expect(finished).toHaveBeenCalledOnce();
      expect(host.persistedAdditional()).toEqual(['Managed']);
      expect(host.events.count('settings_updated')).toBe(1);
    } finally {
      release();
    }
  });
});
