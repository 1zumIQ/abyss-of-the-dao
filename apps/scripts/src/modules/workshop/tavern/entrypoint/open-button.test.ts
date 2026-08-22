import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_OPEN_BUTTON_NAME,
  registerWorkshopOpenButton,
} from './open-button';

type ScriptButton = Readonly<{ name: string; visible: boolean }>;

function installScriptButtonApi(options?: Readonly<{
  appendExistingButtons?: ScriptButton[];
}>): Readonly<{
  buttons: ScriptButton[];
  click(buttonName: string): void;
}> {
  const buttons = [...(options?.appendExistingButtons ?? [])];
  const listeners = new Map<string, Set<() => void>>();
  Object.assign(window as unknown as Record<string, unknown>, {
    getButtonEvent: (buttonName: string) => `button-event:${buttonName}`,
    eventOn: (event: string, listener: () => void) => {
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      return { stop: () => group.delete(listener) };
    },
    appendInexistentScriptButtons: (appended: readonly ScriptButton[]) => {
      for (const button of appended) {
        if (!buttons.some((existing) => existing.name === button.name)) {
          buttons.push({ ...button });
        }
      }
    },
  });
  return {
    buttons,
    click(buttonName) {
      for (const listener of listeners.get(`button-event:${buttonName}`) ?? []) {
        listener();
      }
    },
  };
}

function clearScriptButtonApi(): void {
  const target = window as unknown as Record<string, unknown>;
  delete target.getButtonEvent;
  delete target.eventOn;
  delete target.appendInexistentScriptButtons;
}

afterEach(() => {
  clearScriptButtonApi();
});

describe('Workshop Tavern open button', () => {
  it('registers the fixed Workshop button and opens on click', () => {
    const api = installScriptButtonApi();
    const open = vi.fn();

    registerWorkshopOpenButton(open);

    expect(api.buttons).toContainEqual({
      name: WORKSHOP_OPEN_BUTTON_NAME,
      visible: true,
    });
    expect(open).not.toHaveBeenCalled();
    api.click(WORKSHOP_OPEN_BUTTON_NAME);
    api.click(WORKSHOP_OPEN_BUTTON_NAME);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('keeps an existing Workshop button without duplicating it', () => {
    const api = installScriptButtonApi({
      appendExistingButtons: [{ name: WORKSHOP_OPEN_BUTTON_NAME, visible: true }],
    });

    registerWorkshopOpenButton(vi.fn());

    expect(api.buttons.filter((button) => (
      button.name === WORKSHOP_OPEN_BUTTON_NAME
    ))).toHaveLength(1);
  });

  it('fails closed when script button APIs are unavailable', () => {
    installScriptButtonApi();
    clearScriptButtonApi();

    expect(() => registerWorkshopOpenButton(vi.fn()))
      .toThrow('JS-Slash-Runner script button API is unavailable');
  });
});
