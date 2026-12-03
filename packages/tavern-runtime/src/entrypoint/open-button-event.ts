import { connectTavernFrame } from '../host-operations/tavern-frame';
import { WorkshopBootstrapError } from './bootstrap-error';
/** Shipped Tavern Helper button event identity used by installed scripts. */
export const WORKSHOP_OPEN_BUTTON_NAME = '道渊工坊';

const WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION = Symbol.for(
  '@daoyuan/workshop/tavern/open-button-event-registration',
);

type ButtonEventListener = () => void;

type ButtonEventRegistration = Readonly<{
  event: string;
  listener: ButtonEventListener;
}>;

export function registerWorkshopOpenButtonEvent(
  sourceWindow: Window,
  open: () => void,
): () => void {
  const frame = connectTavernFrame(sourceWindow);
  if (!frame.has('getButtonEvent') || !frame.has('eventOn') || !frame.has('eventRemoveListener')) {
    throw new WorkshopBootstrapError('button-api-missing', 'JS-Slash-Runner button event API is unavailable');
  }
  const previous = Reflect.get(
    sourceWindow,
    WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION,
  ) as ButtonEventRegistration | undefined;
  if (previous) frame.releaseEventListener(previous.event, previous.listener);

  const registration: ButtonEventRegistration = {
    event: frame.readButtonEvent(WORKSHOP_OPEN_BUTTON_NAME) as string,
    listener: () => open(),
  };
  // The listener is registered unwrapped, so a later release can remove it.
  frame.events(registration.event, registration.listener);
  Reflect.set(
    sourceWindow,
    WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION,
    registration,
  );
  return () => {
    if (Reflect.get(sourceWindow, WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION) === registration) {
      Reflect.deleteProperty(sourceWindow, WORKSHOP_OPEN_BUTTON_EVENT_REGISTRATION);
      frame.releaseEventListener(registration.event, registration.listener);
    }
  };
}
