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

  it('keeps one parent command across module reload and uses the latest open capability', async () => {
    const api = installSlashCommandApi();
    const firstOpen = vi.fn();
    const currentOpen = vi.fn();

    registerWorkshopSlashCommand(window, firstOpen);
    vi.resetModules();
    const reloadedModule = await import('./slash-command');
    reloadedModule.registerWorkshopSlashCommand(window, currentOpen);

    expect(api.addCommandObject).toHaveBeenCalledTimes(1);
    expect(api.command(WORKSHOP_OPEN_SLASH_COMMAND)?.callback()).toBe('');
    expect(firstOpen).not.toHaveBeenCalled();
    expect(currentOpen).toHaveBeenCalledOnce();
  });

  it('rejects an externally owned /dymod command', () => {
    const foreignCommand: TestSlashCommand = {
      name: WORKSHOP_OPEN_SLASH_COMMAND,
      callback: vi.fn(),
    };
    const api = installSlashCommandApi({ existingCommand: foreignCommand });

    expect(() => registerWorkshopSlashCommand(window, vi.fn()))
      .toThrow('/dymod is already registered');
    expect(api.addCommandObject).not.toHaveBeenCalled();
    expect(api.command(WORKSHOP_OPEN_SLASH_COMMAND)).toBe(foreignCommand);
  });

  it('fails closed when the slash-command API is unavailable', () => {
    installSlashCommandApi();
    clearSlashCommandApi();

    expect(() => registerWorkshopSlashCommand(window, vi.fn()))
      .toThrow('SillyTavern slash-command API is unavailable');
  });
});
