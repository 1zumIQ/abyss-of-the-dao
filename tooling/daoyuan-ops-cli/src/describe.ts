import { describeFlags, flagName, inputJsonSchema } from './flags';
import type { CommandDefinition, CommandRegistry, OperationBinding } from './registry';
import { commandName, isMutating, selectorValues } from './registry';

/** `--help` and `daoyuan schema` payloads; both read contracts only. */
const GLOBAL_FLAGS = [
  { flag: '--help', description: 'Describe the command instead of running it' },
  { flag: '--json', description: 'Accepted for compatibility; output is always JSON' },
] as const;

export function commandList(commands: CommandRegistry) {
  return commands.map((definition) => ({
    command: commandName(definition.path),
    summary: definition.summary,
    mutating: isMutating(definition),
  }));
}

function bindingHelp(definition: CommandDefinition, binding: OperationBinding) {
  const flags = describeFlags(binding.contract.input);
  const usage = [
    commandName(definition.path),
    ...flags.map((flag) => {
      const value = flag.kind === 'switch' ? flag.flag : `${flag.flag} <${flag.values?.join('|') ?? 'value'}>`;
      return flag.required ? value : `[${value}]`;
    }),
  ].join(' ');
  return {
    usage,
    operation: binding.contract.id,
    summary: binding.contract.summary,
    mutating: binding.contract.mutating,
    flags,
  };
}

export function commandHelp(definition: CommandDefinition, binding?: OperationBinding) {
  const base = { command: commandName(definition.path), globalFlags: GLOBAL_FLAGS };
  if (binding) return { ...base, ...bindingHelp(definition, binding) };
  return {
    ...base,
    summary: definition.summary,
    mutating: isMutating(definition),
    selector: flagName(definition.selector!),
    variants: definition.operations.map((candidate) => ({
      [flagName(definition.selector!)]: selectorValues(definition, candidate),
      ...bindingHelp(definition, candidate),
    })),
  };
}

function bindingSchema(definition: CommandDefinition, binding: OperationBinding) {
  const schema = inputJsonSchema(binding.contract.input);
  const flags = new Map(describeFlags(binding.contract.input).map((flag) => [flag.key, flag.flag.slice(2)]));
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, value]) => [flags.get(key) ?? key, value])),
    required: (schema.required ?? []).map((key) => flags.get(key) ?? key),
    'x-daoyuan': {
      command: commandName(definition.path),
      operation: binding.contract.id,
      mutating: binding.contract.mutating,
      stdin: binding.contract.stdin ?? null,
    },
  };
}

/** JSON Schema of a command's flags, keyed by flag name; one alternative per selected operation. */
export function commandSchema(definition: CommandDefinition) {
  if (!definition.selector) return bindingSchema(definition, definition.operations[0]!);
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    oneOf: definition.operations.map((binding) => bindingSchema(definition, binding)),
    'x-daoyuan': { command: commandName(definition.path), selector: flagName(definition.selector), mutating: isMutating(definition) },
  };
}
