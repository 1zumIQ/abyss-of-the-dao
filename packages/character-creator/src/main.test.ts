import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

const host = {
  maintainCompletedOpening: vi.fn<() => Promise<void>>(),
  isCurrent: vi.fn(() => true), subscribe: vi.fn(() => () => {}), dispose: vi.fn(),
};
vi.mock('./host/character-creator-host', () => ({ createCharacterCreatorHost: vi.fn(async () => host) }));
vi.mock('./directory/client', () => ({ createOpeningDirectoryClient: vi.fn(() => ({ dispose: vi.fn() })) }));
vi.mock('./host/theme', () => ({ connectCharacterCreatorTheme: vi.fn(() => () => {}) }));
vi.mock('./ui/CharacterCreatorApp.vue', () => ({ default: defineComponent(() => () => h('p', 'Creator panel')) }));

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
});
