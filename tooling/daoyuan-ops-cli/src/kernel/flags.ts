import type { OperationContract, OperationReference } from '@daoyuan/cli/operation';
import { z } from 'zod';

import type { CommandRegistry } from './registry';
import { commandForOperation, commandName } from './registry';

/**
 * Flag parsing driven by an operation's input schema: `--kebab-case` flags map
 * to camelCase input keys, booleans are switches, arrays accept repeated or
 * comma-separated values, and every other value is a string the schema
 * validates. Unknown flags, repeated scalars and stray arguments are errors.
 */
type FlagKind = 'switch' | 'list' | 'value';

export type FlagDescription = Readonly<{
  flag: string;
  key: string;
  kind: FlagKind;
  required: boolean;
  description?: string;
  values?: readonly string[];
  default?: unknown;
}>;

type FlagIssue = Readonly<{ flag: string; message: string }>;
export type ParsedFlags =
  | Readonly<{ ok: true; input: Record<string, unknown> }>
  | Readonly<{ ok: false; issues: readonly FlagIssue[] }>;

type JsonSchemaProperty = Readonly<{
  type?: string;
  enum?: readonly unknown[];
  const?: unknown;
  default?: unknown;
  description?: string;
}>;

function kebab(key: string): string {
  return key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
}

export function inputJsonSchema(input: z.ZodObject): Readonly<{
  properties?: Readonly<Record<string, JsonSchemaProperty>>;
  required?: readonly string[];
}> {
  return z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }) as never;
}

export function describeFlags(input: z.ZodObject): readonly FlagDescription[] {
  const schema = inputJsonSchema(input);
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).map(([key, property]) => {
    const kind: FlagKind = property.type === 'boolean' ? 'switch' : property.type === 'array' ? 'list' : 'value';
    const values = property.enum?.map(String);
    return {
      flag: `--${kebab(key)}`,
      key,
      kind,
      required: required.has(key),
      ...(property.description === undefined ? {} : { description: property.description }),
      ...(values === undefined ? {} : { values }),
      ...(property.default === undefined ? {} : { default: property.default }),
    };
  });
}

export function parseFlags(tokens: readonly string[], input: z.ZodObject): ParsedFlags {
  const flags = new Map(describeFlags(input).map((flag) => [flag.flag, flag]));
  const raw: Record<string, unknown> = {};
  const issues: FlagIssue[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (!token.startsWith('--')) {
      issues.push({ flag: token, message: 'Unexpected argument' });
      continue;
    }
    const equals = token.indexOf('=');
    const name = equals === -1 ? token : token.slice(0, equals);
    const flag = flags.get(name);
    if (!flag) {
      issues.push({ flag: name, message: 'Unknown flag' });
      continue;
    }
    if (flag.kind === 'switch') {
      if (equals !== -1) issues.push({ flag: name, message: 'Switch flags take no value' });
      else raw[flag.key] = true;
      continue;
    }
    let value: string | undefined;
    if (equals !== -1) {
      value = token.slice(equals + 1);
    } else if (tokens[index + 1] !== undefined && !tokens[index + 1]!.startsWith('--')) {
      index += 1;
      value = tokens[index];
    }
    if (!value) {
      issues.push({ flag: name, message: 'Missing value' });
      continue;
    }
    if (flag.kind === 'list') {
      const existing = (raw[flag.key] as string[] | undefined) ?? [];
      raw[flag.key] = [...existing, ...value.split(',').filter(Boolean)];
    } else if (flag.key in raw) {
      issues.push({ flag: name, message: 'Repeated flag' });
    } else {
      raw[flag.key] = value;
    }
  }
  if (issues.length > 0) return { ok: false, issues };

  const result = input.safeParse(raw);
  if (result.success) return { ok: true, input: raw };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => {
      const key = issue.path[0];
      return {
        flag: typeof key === 'string' ? `--${kebab(key)}` : '(input)',
        message: key !== undefined && raw[key as string] === undefined ? 'Required' : issue.message,
      };
    }),
  };
}

function quote(value: string): string {
  return /^[\w@%+=:,./-]+$/u.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

/** The exact command line that reproduces `input` for a command path and contract. */
export function renderCommandLine(
  path: readonly string[],
  contract: OperationContract,
  input: Readonly<Record<string, unknown>>,
): string {
  const parts = [commandName(path)];
  for (const flag of describeFlags(contract.input)) {
    const value = input[flag.key];
    if (value === undefined || value === false) continue;
    if (value === true) parts.push(flag.flag);
    else if (Array.isArray(value)) parts.push(flag.flag, quote(value.map(String).join(',')));
    else parts.push(flag.flag, quote(typeof value === 'string' ? value : JSON.stringify(value)));
  }
  return parts.join(' ');
}

export function renderReference(registry: CommandRegistry, reference: OperationReference): string | undefined {
  const match = commandForOperation(registry, reference.operation);
  return match ? renderCommandLine(match.definition.path, match.contract, reference.input) : undefined;
}

/** The value given for one flag, before validation. */
export function flagValue(tokens: readonly string[], key: string): string | undefined {
  const flag = `--${kebab(key)}`;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.startsWith(`${flag}=`)) return token.slice(flag.length + 1);
    if (token === flag) return tokens[index + 1];
  }
  return undefined;
}

export function flagName(key: string): string {
  return `--${kebab(key)}`;
}
