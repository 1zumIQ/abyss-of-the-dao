import { connectTavernFrame } from '../host-operations/tavern-frame';
import { tavernText } from '../messages';
import { WorkshopBootstrapError } from './bootstrap-error';
export const WORKSHOP_OPEN_SLASH_COMMAND = 'dymod';

const dispatcher = Symbol.for('@daoyuan/workshop/tavern/slash-dispatcher');
type SlashHost = Window & { [dispatcher]?: { open?: () => void } };

export function releaseWorkshopSlashCommand(host: SlashHost, open: () => void): void {
  const current = host[dispatcher];
  if (current?.open === open) delete current.open;
}

export function registerWorkshopSlashCommand(
  host: SlashHost,
  open: () => void,
): void {
  const current = host[dispatcher];
  if (current) {
    current.open = open;
    return;
  }
  const slot: { open?: () => void } = { open };
  const frame = connectTavernFrame(host);
  const registration = frame.registerSlashCommand({
    name: WORKSHOP_OPEN_SLASH_COMMAND,
    callback: () => {
      if (slot.open) slot.open();
      else frame.toast('warning', tavernText("Enable the Workshop script to open Workshop."), tavernText("DaoYuan Workshop"), {});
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
  host[dispatcher] = slot;
}
