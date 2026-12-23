import 'server-only';

export type PostgresErrorMatch = Readonly<{
  code: string;
  constraint?: string | readonly string[];
}>;

export type PostgresErrorDetails = Readonly<{
  code: string;
  constraint?: string;
}>;

function readProperty(value: object, property: 'code' | 'constraint' | 'cause'): unknown {
  try {
    return Reflect.get(value, property);
  } catch {
    // A property that throws when read is no PostgreSQL detail; the error itself stays with its caller.
    return undefined;
  }
}

function matchesConstraint(
  constraint: unknown,
  expected: PostgresErrorMatch['constraint'],
): boolean {
  if (expected === undefined) return true;
  if (typeof constraint !== 'string') return false;
  return typeof expected === 'string'
    ? constraint === expected
    : expected.includes(constraint);
}

/**
 * Finds a PostgreSQL error in a wrapped `cause` chain without trusting the
 * shape of driver or framework errors.
 */
export function findPostgresError(
  error: unknown,
  expected: PostgresErrorMatch,
): PostgresErrorDetails | null {
  const visited = new Set<object>();
  let current: unknown = error;

  while (typeof current === 'object' && current !== null && !visited.has(current)) {
    visited.add(current);
    const code = readProperty(current, 'code');
    const constraint = readProperty(current, 'constraint');

    if (code === expected.code && matchesConstraint(constraint, expected.constraint)) {
      return Object.freeze({
        code,
        ...(typeof constraint === 'string' ? { constraint } : {}),
      });
    }

    current = readProperty(current, 'cause');
  }

  return null;
}
