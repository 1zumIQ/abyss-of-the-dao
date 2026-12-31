import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

import type { CharacterCreatorHost } from './host/character-creator-host';
import { ccText } from './i18n';

type HostListener = Parameters<CharacterCreatorHost['subscribe']>[0];
const listeners: HostListener[] = [];
const host = {
  maintainCompletedOpening: vi.fn<() => Promise<void>>(),
  isCurrent: vi.fn(() => true), subscribe: vi.fn((listener: HostListener) => { listeners.push(listener); return () => {}; }), dispose: vi.fn(),
};
vi.mock('./host/character-creator-host', () => ({ createCharacterCreatorHost: vi.fn(async () => host) }));
vi.mock('./directory/client', () => ({ createOpeningDirectoryClient: vi.fn(() => ({ dispose: vi.fn() })) }));
vi.mock('./host/theme', () => ({ connectCharacterCreatorTheme: vi.fn(() => () => {}) }));
vi.mock('./ui/CharacterCreatorApp.vue', () => ({ default: defineComponent(() => () => h('p', 'Creator panel')) }));

const { createCharacterCreatorHost } = await import('./host/character-creator-host');
const { bootstrapCharacterCreator } = await import('./main');

afterEach(() => { document.body.replaceChildren(); vi.clearAllMocks(); });

describe('character creator bootstrap', () => {
  it('mounts the panel without waiting for completed-opening book upkeep', async () => {
    const element = document.createElement('div');
    element.id = 'daoyuan-character-creator';
    document.body.append(element);
    // Upkeep that never settles, like a delayed Tavern settings read.
    host.maintainCompletedOpening.mockReturnValue(new Promise<void>(() => {}));
    const creator = await bootstrapCharacterCreator(window, { workshopOrigin: 'https://workshop.test' });
    expect(element.textContent).toBe('Creator panel');
    expect(host.maintainCompletedOpening).toHaveBeenCalledOnce();
    creator.dispose();
  });

  it('reports a panel that cannot be restored after a chat switch as its own failure', async () => {
    const element = document.createElement('div');
    element.id = 'daoyuan-character-creator';
    document.body.append(element);
    const creator = await bootstrapCharacterCreator(window, { workshopOrigin: 'https://workshop.test' });
    const failure = new Error('Tavern bridge unavailable');
    vi.mocked(createCharacterCreatorHost).mockRejectedValueOnce(failure);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    listeners.at(-1)!({ type: 'target-changed', message: { key: 'Chat changed' } });

    await vi.waitFor(() => { expect(element.textContent).toBe(ccText('Could not restore the current chat. Reopen the creator.')); });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('restore-chat failed'), failure);
    errors.mockRestore();
    creator.dispose();
  });
});
