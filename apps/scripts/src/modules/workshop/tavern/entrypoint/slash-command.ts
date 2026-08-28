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

const WORKSHOP_SLASH_COMMAND_OWNER_FIELD =
  '__daoyuanWorkshopSlashCommandOwner';
const WORKSHOP_SLASH_COMMAND_OWNER =
  '@daoyuan/workshop/tavern/dymod';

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
  const context: unknown = Reflect.get(sourceWindow, 'SillyTavern');
  if (!isObjectLike(context)) {
    throw new TypeError('SillyTavern slash-command API is unavailable');
  }
  const parser: unknown = Reflect.get(context, 'SlashCommandParser');
  const commandFactory: unknown = Reflect.get(context, 'SlashCommand');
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

function createOpenCallback(open: () => void): () => string {
  return () => {
    open();
    return '';
  };
}

function isWorkshopOwnedCommand(command: unknown): command is object {
  return (
    isObjectLike(command)
    && Reflect.get(command, WORKSHOP_SLASH_COMMAND_OWNER_FIELD)
      === WORKSHOP_SLASH_COMMAND_OWNER
  );
}

function markWorkshopOwnership(command: object): void {
  const marked = Reflect.defineProperty(
    command,
    WORKSHOP_SLASH_COMMAND_OWNER_FIELD,
    {
      configurable: false,
      enumerable: false,
      value: WORKSHOP_SLASH_COMMAND_OWNER,
      writable: false,
    },
  );
  if (!marked) {
    throw new TypeError('/dymod registration failed');
  }
}

function updateOpenCallback(command: object, open: () => void): void {
  const callback = createOpenCallback(open);
  if (
    !Reflect.set(command, 'callback', callback)
    || Reflect.get(command, 'callback') !== callback
  ) {
    throw new TypeError('/dymod registration failed');
  }
}

export function registerWorkshopSlashCommand(
  sourceWindow: Window,
  open: () => void,
): void {
  const { parser, commandFactory } = requireSlashCommandApi(sourceWindow);
  const existingCommand = parser.commands[WORKSHOP_OPEN_SLASH_COMMAND];
  if (existingCommand !== undefined) {
    if (!isWorkshopOwnedCommand(existingCommand)) {
      throw new TypeError('/dymod is already registered by another owner');
    }
    updateOpenCallback(existingCommand, open);
    return;
  }
  if (Object.hasOwn(parser.commands, WORKSHOP_OPEN_SLASH_COMMAND)) {
    throw new TypeError('/dymod is already registered by another owner');
  }

  const command = commandFactory.fromProps({
    name: WORKSHOP_OPEN_SLASH_COMMAND,
    callback: createOpenCallback(open),
    helpString: '打开道渊工坊。',
  });
  if (!isObjectLike(command)) {
    throw new TypeError('SillyTavern slash-command API is unavailable');
  }
  markWorkshopOwnership(command);
  parser.addCommandObject(command);
  if (parser.commands[WORKSHOP_OPEN_SLASH_COMMAND] !== command) {
    throw new TypeError('/dymod registration failed');
  }
}
