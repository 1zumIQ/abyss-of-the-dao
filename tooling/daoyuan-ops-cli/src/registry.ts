import type { OperationContract } from '@daoyuan/cli/operation';

/**
 * A command is a path bound to operations. Each binding pairs an operation's
 * contract, imported eagerly for parsing, `--help` and `schema`, with the
 * module specifier of its implementation, loaded only inside the worker.
 *
 * A command with a `selector` dispatches on one of its flags (`--scope`,
 * `--app`) to operations that different owners implement; every binding's
 * contract declares that flag as the literal or enum values it serves.
 */
export type OperationBinding = Readonly<{
  contract: OperationContract;
  /** Module whose default export is the operation implementing `contract`. */
  implementation: string;
}>;

export type CommandDefinition = Readonly<{
  path: readonly string[];
  summary: string;
  /** Input key whose flag selects the binding; absent for single-operation commands. */
  selector?: string;
  operations: readonly OperationBinding[];
}>;

export type CommandRegistry = readonly CommandDefinition[];

export function command(path: readonly string[], binding: OperationBinding): CommandDefinition {
  return { path, summary: binding.contract.summary, operations: [binding] };
}

export function selectorCommand(
  path: readonly string[],
  selector: string,
  summary: string,
  operations: readonly OperationBinding[],
): CommandDefinition {
  return { path, summary, selector, operations };
}

export function commandName(path: readonly string[]): string {
  return ['daoyuan', ...path].join(' ');
}

export function isMutating(definition: CommandDefinition): boolean {
  return definition.operations.some((binding) => binding.contract.mutating);
}

/** Values of the selector flag a binding serves. */
export function selectorValues(definition: CommandDefinition, binding: OperationBinding): readonly string[] {
  const field = definition.selector ? binding.contract.input.shape[definition.selector] : undefined;
  if (!field) return [];
  const options = (field as { options?: readonly unknown[]; values?: ReadonlySet<unknown> }).options
    ?? [...((field as { values?: ReadonlySet<unknown> }).values ?? [])];
  return options.map(String);
}

export function selectBinding(definition: CommandDefinition, value: string | undefined): OperationBinding | undefined {
  if (!definition.selector) return definition.operations[0];
  return value === undefined
    ? undefined
    : definition.operations.find((binding) => selectorValues(definition, binding).includes(value));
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

export function bindingForOperation(
  registry: CommandRegistry,
  operationId: string,
): Readonly<{ definition: CommandDefinition; binding: OperationBinding }> | undefined {
  for (const definition of registry) {
    const binding = definition.operations.find((candidate) => candidate.contract.id === operationId);
    if (binding) return { definition, binding };
  }
  return undefined;
}

export function assertValidRegistry(registry: CommandRegistry): void {
  const paths = new Set<string>();
  const operations = new Set<string>();
  for (const definition of registry) {
    const path = definition.path.join(' ');
    if (paths.has(path)) throw new Error(`Duplicate command ${path}`);
    paths.add(path);
    if (!definition.selector && definition.operations.length !== 1) {
      throw new Error(`Command ${path} binds several operations without a selector`);
    }
    const served = new Set<string>();
    for (const binding of definition.operations) {
      if (operations.has(binding.contract.id)) throw new Error(`Duplicate operation ${binding.contract.id}`);
      operations.add(binding.contract.id);
      if (!definition.selector) continue;
      const values = selectorValues(definition, binding);
      if (values.length === 0) throw new Error(`${binding.contract.id} does not declare selector ${definition.selector}`);
      for (const value of values) {
        if (served.has(value)) throw new Error(`Command ${path} serves ${definition.selector}=${value} twice`);
        served.add(value);
      }
    }
  }
}
