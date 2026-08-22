export const WORKSHOP_OPEN_BUTTON_NAME = '道渊工坊';

type ScriptButton = Readonly<{
  name: string;
  visible: boolean;
}>;

type ScriptButtonApi = Readonly<{
  getButtonEvent(buttonName: string): string;
  eventOn(event: string, listener: () => void): unknown;
  appendInexistentScriptButtons(buttons: readonly ScriptButton[]): unknown;
}>;

export function registerWorkshopOpenButton(open: () => void): void {
  const candidate = window as unknown as Partial<ScriptButtonApi>;
  if (
    typeof candidate.getButtonEvent !== 'function'
    || typeof candidate.eventOn !== 'function'
    || typeof candidate.appendInexistentScriptButtons !== 'function'
  ) {
    throw new TypeError('JS-Slash-Runner script button API is unavailable');
  }
  const { getButtonEvent, eventOn, appendInexistentScriptButtons } = candidate;
  appendInexistentScriptButtons([
    { name: WORKSHOP_OPEN_BUTTON_NAME, visible: true },
  ]);
  eventOn(getButtonEvent(WORKSHOP_OPEN_BUTTON_NAME), () => open());
}
