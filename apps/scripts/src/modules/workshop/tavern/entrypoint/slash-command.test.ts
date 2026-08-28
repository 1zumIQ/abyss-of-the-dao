import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_OPEN_SLASH_COMMAND,
  registerWorkshopSlashCommand,
} from './slash-command';

type TestSlashCommand = Readonly<{
  name: string;
  callback(): unknown;
  helpString?: string;
}>;

function installSlashCommandApi(options?: Readonly<{
  existingCommand?: TestSlashCommand;
}>): Readonly<{
  addCommandObject: ReturnType<typeof vi.fn>;
  command(commandName: string): TestSlashCommand | undefined;
}> {
  const commands: Record<string, TestSlashCommand> = {};
  if (options?.existingCommand) {
    commands[options.existingCommand.name] = options.existingCommand;
  }
  const addCommandObject = vi.fn((command: TestSlashCommand) => {
    commands[command.name] = command;
  });
  Object.assign(window as unknown as Record<string, unknown>, {
    SillyTavern: {
      SlashCommandParser: {
        commands,
        addCommandObject,
      },
      SlashCommand: {
        fromProps: (properties: TestSlashCommand) => ({ ...properties }),
      },
    },
  });
  return {
    addCommandObject,
    command(commandName) {
      return commands[commandName];
    },
  };
}

function clearSlashCommandApi(): void {
  const target = window as unknown as Record<string, unknown>;
  delete target.SillyTavern;
  delete target.SlashCommandParser;
  delete target.SlashCommand;
}

afterEach(() => {
  clearSlashCommandApi();
});

describe('Workshop Tavern slash command', () => {
  it('registers /dymod through the JS-Slash-Runner SillyTavern context and opens Workshop without writing to the pipe', () => {
    const api = installSlashCommandApi();
    const open = vi.fn();

    registerWorkshopSlashCommand(window, open);

    const source = window as unknown as Record<string, unknown>;
    const command = api.command(WORKSHOP_OPEN_SLASH_COMMAND);
    expect(source.SlashCommandParser).toBeUndefined();
    expect(source.SlashCommand).toBeUndefined();
    expect(command?.name).toBe('dymod');
    expect(open).not.toHaveBeenCalled();
    expect(command?.callback()).toBe('');
    expect(command?.callback()).toBe('');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('replaces the current command on every bootstrap and uses the latest open capability', () => {
    const api = installSlashCommandApi();
    const firstOpen = vi.fn();
    const currentOpen = vi.fn();

    registerWorkshopSlashCommand(window, firstOpen);
    const previousCommand = api.command(WORKSHOP_OPEN_SLASH_COMMAND);
    registerWorkshopSlashCommand(window, currentOpen);

    const currentCommand = api.command(WORKSHOP_OPEN_SLASH_COMMAND);
    expect(api.addCommandObject).toHaveBeenCalledTimes(2);
    expect(currentCommand).not.toBe(previousCommand);
    expect(currentCommand?.callback()).toBe('');
    expect(firstOpen).not.toHaveBeenCalled();
    expect(currentOpen).toHaveBeenCalledOnce();
  });

  it('replaces any existing /dymod command with the current Workshop command', () => {
    const previousCallback = vi.fn();
    const previousCommand: TestSlashCommand = {
      name: WORKSHOP_OPEN_SLASH_COMMAND,
      callback: previousCallback,
    };
    const api = installSlashCommandApi({ existingCommand: previousCommand });
    const open = vi.fn();

    registerWorkshopSlashCommand(window, open);

    const currentCommand = api.command(WORKSHOP_OPEN_SLASH_COMMAND);
    expect(api.addCommandObject).toHaveBeenCalledOnce();
    expect(currentCommand).not.toBe(previousCommand);
    expect(currentCommand?.callback()).toBe('');
    expect(previousCallback).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
  });

  it('fails closed when the slash-command API is unavailable', () => {
    installSlashCommandApi();
    clearSlashCommandApi();

    expect(() => registerWorkshopSlashCommand(window, vi.fn()))
      .toThrow('SillyTavern slash-command API is unavailable');
  });
});
