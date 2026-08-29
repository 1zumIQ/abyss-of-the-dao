import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_OPEN_BUTTON_NAME,
  registerWorkshopOpenButtonEvent,
} from './open-button-event';

type ButtonEventFixture = Readonly<{
  sourceWindow: Window;
  emitButtonClick(): void;
  listenerCount(): number;
  eventRemoveListener: ReturnType<typeof vi.fn>;
}>;

function createButtonEventFixture(): ButtonEventFixture {
  const event = `button-event:${WORKSHOP_OPEN_BUTTON_NAME}`;
  const listeners = new Set<() => void>();
  const eventRemoveListener = vi.fn((candidate: string, listener: () => void) => {
    if (candidate === event) listeners.delete(listener);
  });
  const sourceWindow = {
    getButtonEvent: vi.fn((buttonName: string) => `button-event:${buttonName}`),
    eventOn: vi.fn((candidate: string, listener: () => void) => {
      if (candidate !== event) throw new TypeError('Unexpected button event');
      listeners.add(listener);
      return { stop: () => listeners.delete(listener) };
    }),
    eventRemoveListener,
  } as unknown as Window;
  return {
    sourceWindow,
    emitButtonClick() {
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
    eventRemoveListener,
  };
}

describe('Workshop Tavern open button event', () => {
  it('opens from the existing button event without a button mutation API', () => {
    const fixture = createButtonEventFixture();
    const open = vi.fn();

    registerWorkshopOpenButtonEvent(fixture.sourceWindow, open);

    expect('appendInexistentScriptButtons' in fixture.sourceWindow).toBe(false);
    expect(fixture.listenerCount()).toBe(1);
    fixture.emitButtonClick();
    fixture.emitButtonClick();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('replaces its previous listener with the latest open capability', () => {
    const fixture = createButtonEventFixture();
    const externalListener = vi.fn();
    const source = fixture.sourceWindow as unknown as {
      eventOn(event: string, listener: () => void): unknown;
    };
    source.eventOn(
      `button-event:${WORKSHOP_OPEN_BUTTON_NAME}`,
      externalListener,
    );
    const firstOpen = vi.fn();
    const currentOpen = vi.fn();

    registerWorkshopOpenButtonEvent(fixture.sourceWindow, firstOpen);
    fixture.emitButtonClick();
    registerWorkshopOpenButtonEvent(fixture.sourceWindow, currentOpen);

    expect(fixture.listenerCount()).toBe(2);
    fixture.emitButtonClick();
    expect(externalListener).toHaveBeenCalledTimes(2);
    expect(firstOpen).toHaveBeenCalledTimes(1);
    expect(currentOpen).toHaveBeenCalledTimes(1);
    expect(fixture.eventRemoveListener).toHaveBeenCalledOnce();
  });

  it.each([
    'getButtonEvent',
    'eventOn',
    'eventRemoveListener',
  ] as const)('fails clearly when %s is unavailable', (missingApi) => {
    const fixture = createButtonEventFixture();
    delete (fixture.sourceWindow as unknown as Record<string, unknown>)[missingApi];

    expect(() => registerWorkshopOpenButtonEvent(
      fixture.sourceWindow,
      vi.fn(),
    )).toThrow('JS-Slash-Runner button event API is unavailable');
  });
});
