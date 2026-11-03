import { connectTavernFrame } from '../host-operations/tavern-frame';
import { tavernText } from '../messages';
import { WorkshopBootstrapError } from './bootstrap-error';
export const WORKSHOP_OPEN_SLASH_COMMAND = 'dymod';

export function registerWorkshopSlashCommand(
  sourceWindow: Window,
  open: () => void,
): void {
  const registration = connectTavernFrame(sourceWindow).registerSlashCommand({
    name: WORKSHOP_OPEN_SLASH_COMMAND,
    callback: () => {
      open();
      return '';
    },
    helpString: tavernText("Open DaoYuan Workshop."),
  });
  if (registration === 'unavailable') {
    throw new WorkshopBootstrapError('slash-command-unavailable', 'SillyTavern slash-command API is unavailable');
  }
  if (registration === 'not-registered') {
    throw new WorkshopBootstrapError('slash-command-registration-failed', '/dymod registration failed');
  }
}
