import type { OperationContract } from './operation';

/**
 * A command is a path bound to exactly one capability contract, whose id is
 * the path joined by dots. The contract carries everything parsing, `--help`
 * and `schema` need; only the worker loads the implementation.
 */
export type CommandDefinition = Readonly<{
  path: readonly string[];
  contract: OperationContract;
}>;

export type CommandRegistry = readonly CommandDefinition[];

/** Input keys that would select code by App or rule surface; commands name what they act on instead. */
export const FORBIDDEN_INPUT_KEYS = ['app', 'scope'] as const;

export function command(path: readonly string[], contract: OperationContract): CommandDefinition {
  return { path, contract };
}

export function commandName(path: readonly string[]): string {
  return ['daoyuan', ...path].join(' ');
}

/** The longest registered path that prefixes `tokens`. */
export function resolveCommand(
  registry: CommandRegistry,
  tokens: readonly string[],
): CommandDefinition | null {
  let match: CommandDefinition | null = null;
  for (const definition of registry) {
    const fits = definition.path.length <= tokens.length
      && definition.path.every((segment, index) => tokens[index] === segment);
    if (fits && (!match || definition.path.length > match.path.length)) match = definition;
  }
  return match;
}

/** Commands below a partial path such as `db` or `storage cors`. */
export function commandsUnder(registry: CommandRegistry, prefix: readonly string[]): CommandRegistry {
  return registry.filter((definition) => (
    prefix.every((segment, index) => definition.path[index] === segment)
  ));
}

export function commandForOperation(registry: CommandRegistry, operationId: string): CommandDefinition | undefined {
  return registry.find((definition) => definition.contract.id === operationId);
}

export function assertValidRegistry(registry: CommandRegistry): void {
  const paths = new Set<string>();
  for (const { path, contract } of registry) {
    const name = path.join(' ');
    if (paths.has(name)) throw new Error(`Duplicate command ${name}`);
    paths.add(name);
    if (contract.id !== path.join('.')) throw new Error(`Command ${name} binds ${contract.id}, not ${path.join('.')}`);
    for (const key of FORBIDDEN_INPUT_KEYS) {
      if (key in contract.input.shape) throw new Error(`${contract.id} declares --${key}; name what the command acts on instead`);
    }
    if (contract.runsIn.kind === 'each' && contract.runsIn.facet === 'ruleset' && !('ruleset' in contract.input.shape)) {
      throw new Error(`${contract.id} runs for each ruleset but has no --ruleset flag`);
    }
    if (contract.runsIn.kind === 'each' && contract.runsIn.facet === 'worker' && !('worker' in contract.input.shape)) {
      throw new Error(`${contract.id} runs for each worker but has no --worker flag`);
    }
    if (contract.execution === 'stream' && (contract.runsIn.kind !== 'cli' || contract.mutating || contract.stdin !== undefined)) {
      throw new Error(`${contract.id} streams; it must run in the CLI, be read-only and take no secret`);
    }
  }
}
