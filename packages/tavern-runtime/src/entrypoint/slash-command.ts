import { findSillyTavern } from '../host-operations/host-window';
import { tavernText } from '../messages';
import { WorkshopBootstrapError } from './bootstrap-error';
export const WORKSHOP_OPEN_SLASH_COMMAND = 'dymod';

type SlashCommandDefinition = Readonly<{
  name: string;
  callback: () => string;
  helpString: string;
}>;

type SlashCommandParserApi = Readonly<{
  commands: Record<string, unknown>;
  addCommandObject(command: unknown): unknown;
}>;

type SlashCommandFactory = Readonly<{
  fromProps(properties: SlashCommandDefinition): unknown;
}>;

function isObjectLike(value: unknown): value is object {
  return (
    (typeof value === 'object' && value !== null)
    || typeof value === 'function'
  );
}

function requireSlashCommandApi(sourceWindow: Window): Readonly<{
  parser: object & SlashCommandParserApi;
  commandFactory: object & SlashCommandFactory;
}> {
  const context = findSillyTavern(sourceWindow);
  if (context === null) {
    throw new WorkshopBootstrapError('slash-command-unavailable', 'SillyTavern slash-command API is unavailable');
  }
  const parser: unknown = Reflect.get(context, 'SlashCommandParser');
  const commandFactory: unknown = Reflect.get(context, 'SlashCommand');
  if (!isObjectLike(parser) || !isObjectLike(commandFactory)) {
    throw new WorkshopBootstrapError('slash-command-unavailable', 'SillyTavern slash-command API is unavailable');
  }
  const commands: unknown = Reflect.get(parser, 'commands');
  const addCommandObject: unknown = Reflect.get(parser, 'addCommandObject');
  const fromProps: unknown = Reflect.get(commandFactory, 'fromProps');
  if (
    typeof commands !== 'object'
    || commands === null
    || typeof addCommandObject !== 'function'
    || typeof fromProps !== 'function'
  ) {
    throw new WorkshopBootstrapError('slash-command-unavailable', 'SillyTavern slash-command API is unavailable');
  }
  return {
    parser: parser as object & SlashCommandParserApi,
    commandFactory: commandFactory as object & SlashCommandFactory,
  };
}

export function registerWorkshopSlashCommand(
  sourceWindow: Window,
  open: () => void,
): void {
  const { parser, commandFactory } = requireSlashCommandApi(sourceWindow);
  const command = commandFactory.fromProps({
    name: WORKSHOP_OPEN_SLASH_COMMAND,
    callback: () => {
      open();
      return '';
    },
    helpString: tavernText("Open DaoYuan Workshop."),
  });
  if (!isObjectLike(command)) {
    throw new WorkshopBootstrapError('slash-command-unavailable', 'SillyTavern slash-command API is unavailable');
  }
  parser.addCommandObject(command);
  if (parser.commands[WORKSHOP_OPEN_SLASH_COMMAND] !== command) {
    throw new WorkshopBootstrapError('slash-command-registration-failed', '/dymod registration failed');
  }
}
