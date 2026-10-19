import { WorkshopBootstrapError } from './bootstrap-error';
/** Shipped Tavern Helper button event identity used by installed scripts. */
export const WORKSHOP_OPEN_BUTTON_NAME = '道渊工坊';

const WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION = Symbol.for(
  '@daoyuan/workshop/tavern/open-button-event-registration',
);

type ButtonEventListener = () => void;

type ButtonEventApi = Readonly<{
  getButtonEvent(buttonName: string): string;
  eventOn(event: string, listener: ButtonEventListener): unknown;
  eventRemoveListener(event: string, listener: ButtonEventListener): unknown;
}>;

type ButtonEventRegistration = Readonly<{
  event: string;
  listener: ButtonEventListener;
}>;

function requireButtonEventApi(sourceWindow: Window): ButtonEventApi {
  const candidate = sourceWindow as unknown as Partial<ButtonEventApi>;
  if (
    typeof candidate.getButtonEvent !== 'function'
    || typeof candidate.eventOn !== 'function'
    || typeof candidate.eventRemoveListener !== 'function'
  ) {
    throw new WorkshopBootstrapError('button-api-missing', 'JS-Slash-Runner button event API is unavailable');
  }
  return candidate as ButtonEventApi;
}

export function registerWorkshopOpenButtonEvent(
  sourceWindow: Window,
  open: () => void,
): void {
  const api = requireButtonEventApi(sourceWindow);
  const previous = Reflect.get(
    sourceWindow,
    WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION,
  ) as ButtonEventRegistration | undefined;
  if (previous) {
    api.eventRemoveListener.call(
      sourceWindow,
      previous.event,
      previous.listener,
    );
  }

  const registration: ButtonEventRegistration = {
    event: api.getButtonEvent.call(sourceWindow, WORKSHOP_OPEN_BUTTON_NAME),
    listener: () => open(),
  };
  api.eventOn.call(sourceWindow, registration.event, registration.listener);
  Reflect.set(
    sourceWindow,
    WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION,
    registration,
  );
}
