export type PostgresPoolClient = Readonly<{
  release(error?: Error | boolean): void;
}>;

export type PostgresPool<Client extends PostgresPoolClient> = Readonly<{
  connect(): Promise<Client>;
  end(): Promise<void>;
}>;

type OperationOutcome<Result> =
  | Readonly<{ ok: true; value: Result }>
  | Readonly<{ ok: false; error: unknown }>;

/**
 * Owns one short-lived PostgreSQL pool and preserves both the operation failure and
 * every cleanup failure. Callers add their domain-specific stage at the edge.
 */
export async function withPostgresPoolClient<
  Client extends PostgresPoolClient,
  Result = unknown,
>(
  pool: PostgresPool<Client>,
  action: (client: Client) => Result | Promise<Result>,
): Promise<Result> {
  let client: Client | undefined;
  let outcome: OperationOutcome<Result>;
  try {
    client = await pool.connect();
    outcome = Object.freeze({ ok: true, value: await action(client) });
  } catch (error) {
    outcome = Object.freeze({ ok: false, error });
  }

  const cleanupErrors: unknown[] = [];
  if (client !== undefined) {
    try {
      client.release(!outcome.ok);
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  try {
    await pool.end();
  } catch (error) {
    cleanupErrors.push(error);
  }

  if (cleanupErrors.length > 0) {
    throw new AggregateError(
      outcome.ok ? cleanupErrors : [outcome.error, ...cleanupErrors],
      'POSTGRES_POOL_SESSION_CLEANUP_FAILED',
    );
  }
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}
