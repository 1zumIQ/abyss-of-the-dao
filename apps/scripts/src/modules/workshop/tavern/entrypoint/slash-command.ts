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

type WorkshopSlashCommandRegistration = Readonly<{
  command: object;
  state: { open: () => void };
}>;

const registrations = new WeakMap<object, WorkshopSlashCommandRegistration>();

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
  const source = sourceWindow as Window & Record<string, unknown>;
  const parser = source.SlashCommandParser;
  const commandFactory = source.SlashCommand;
  if (!isObjectLike(parser) || !isObjectLike(commandFactory)) {
    throw new TypeError('SillyTavern slash-command API is unavailable');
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
    throw new TypeError('SillyTavern slash-command API is unavailable');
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
  const registered = registrations.get(parser);
  if (registered) {
    if (parser.commands[WORKSHOP_OPEN_SLASH_COMMAND] !== registered.command) {
      throw new TypeError('/dymod is already registered by another owner');
    }
    registered.state.open = open;
    return;
  }
  if (Object.hasOwn(parser.commands, WORKSHOP_OPEN_SLASH_COMMAND)) {
    throw new TypeError('/dymod is already registered by another owner');
  }

  const state = { open };
  const command = commandFactory.fromProps({
    name: WORKSHOP_OPEN_SLASH_COMMAND,
    callback: () => {
      state.open();
      return '';
    },
    helpString: '打开道渊工坊。',
  });
  if (!isObjectLike(command)) {
    throw new TypeError('SillyTavern slash-command API is unavailable');
  }
  parser.addCommandObject(command);
  if (parser.commands[WORKSHOP_OPEN_SLASH_COMMAND] !== command) {
    throw new TypeError('/dymod registration failed');
  }
  registrations.set(parser, { command, state });
}
