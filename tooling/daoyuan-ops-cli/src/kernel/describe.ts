import { describeFlags, inputJsonSchema } from './flags';
import type { CommandDefinition, CommandRegistry } from './registry';
import { commandName } from './registry';

/** `--help` and `daoyuan schema` payloads; both read contracts only. */
const GLOBAL_FLAGS = [
  { flag: '--help', description: 'Describe the command instead of running it' },
  { flag: '--json', description: 'Accepted for compatibility; output is always JSON' },
] as const;

export function commandList(commands: CommandRegistry) {
  return commands.map((definition) => ({
    command: commandName(definition.path),
    summary: definition.contract.summary,
    mutating: definition.contract.mutating,
  }));
}

export function commandHelp({ path, contract }: CommandDefinition) {
  const flags = describeFlags(inputJsonSchema(contract.input));
  const usage = [
    commandName(path),
    ...flags.map((flag) => {
      const value = flag.kind === 'switch' ? flag.flag : `${flag.flag} <${flag.values?.join('|') ?? 'value'}>`;
      return flag.required ? value : `[${value}]`;
    }),
  ].join(' ');
  return {
    command: commandName(path),
    globalFlags: GLOBAL_FLAGS,
    usage,
    operation: contract.id,
    summary: contract.summary,
    mutating: contract.mutating,
    flags,
  };
}

/** JSON Schema of a command's flags, keyed by flag name. */
export function commandSchema({ path, contract }: CommandDefinition) {
  const schema = inputJsonSchema(contract.input);
  const flags = new Map(describeFlags(schema).map((flag) => [flag.key, flag.flag.slice(2)]));
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, value]) => [flags.get(key) ?? key, value])),
    required: (schema.required ?? []).map((key) => flags.get(key) ?? key),
    'x-daoyuan': {
      command: commandName(path),
      operation: contract.id,
      mutating: contract.mutating,
      stdin: contract.stdin ?? null,
    },
  };
}
