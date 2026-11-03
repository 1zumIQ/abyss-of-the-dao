import type { OperationContract } from '@daoyuan/cli/operation';

/**
 * A command is a path bound to operation contracts. A contract carries
 * everything parsing, `--help` and `schema` need, plus the workspace module
 * implementing it, which only the worker loads.
 *
 * A command with a `selector` dispatches on one of its flags (`--scope`,
 * `--app`) to operations that different workspaces implement; every
 * contract declares that flag as the literal or enum values it serves.
 */
export type CommandDefinition = Readonly<{
  path: readonly string[];
  summary: string;
  /** Input key whose flag selects the operation; absent for single-operation commands. */
  selector?: string;
  operations: readonly OperationContract[];
}>;

export type CommandRegistry = readonly CommandDefinition[];

export function command(path: readonly string[], contract: OperationContract): CommandDefinition {
  return { path, summary: contract.summary, operations: [contract] };
}

export function selectorCommand(
  path: readonly string[],
  selector: string,
  summary: string,
  operations: readonly OperationContract[],
): CommandDefinition {
  return { path, summary, selector, operations };
}

export function commandName(path: readonly string[]): string {
  return ['daoyuan', ...path].join(' ');
}

export function isMutating(definition: CommandDefinition): boolean {
  return definition.operations.some((contract) => contract.mutating);
}

/** Values of the selector flag a contract serves. */
export function selectorValues(definition: CommandDefinition, contract: OperationContract): readonly string[] {
  const field = definition.selector ? contract.input.shape[definition.selector] : undefined;
  if (!field) return [];
  const options = (field as { options?: readonly unknown[]; values?: ReadonlySet<unknown> }).options
    ?? [...((field as { values?: ReadonlySet<unknown> }).values ?? [])];
  return options.map(String);
}

export function selectOperation(definition: CommandDefinition, value: string | undefined): OperationContract | undefined {
  if (!definition.selector) return definition.operations[0];
  return value === undefined
    ? undefined
    : definition.operations.find((contract) => selectorValues(definition, contract).includes(value));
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

export function commandForOperation(
  registry: CommandRegistry,
  operationId: string,
): Readonly<{ definition: CommandDefinition; contract: OperationContract }> | undefined {
  for (const definition of registry) {
    const contract = definition.operations.find((candidate) => candidate.id === operationId);
    if (contract) return { definition, contract };
  }
  return undefined;
}

export function assertValidRegistry(registry: CommandRegistry): void {
  const paths = new Set<string>();
  const operations = new Set<string>();
  const modules = new Set<string>();
  for (const definition of registry) {
    const path = definition.path.join(' ');
    if (paths.has(path)) throw new Error(`Duplicate command ${path}`);
    paths.add(path);
    if (!definition.selector && definition.operations.length !== 1) {
      throw new Error(`Command ${path} binds several operations without a selector`);
    }
    const served = new Set<string>();
    for (const contract of definition.operations) {
      if (operations.has(contract.id)) throw new Error(`Duplicate operation ${contract.id}`);
      operations.add(contract.id);
      const module = `${contract.runtime.workspace}/${contract.runtime.module}`;
      if (modules.has(module)) throw new Error(`Module ${module} implements several operations`);
      modules.add(module);
      if (!definition.selector) continue;
      const values = selectorValues(definition, contract);
      if (values.length === 0) throw new Error(`${contract.id} does not declare selector ${definition.selector}`);
      for (const value of values) {
        if (served.has(value)) throw new Error(`Command ${path} serves ${definition.selector}=${value} twice`);
        served.add(value);
      }
    }
  }
}
