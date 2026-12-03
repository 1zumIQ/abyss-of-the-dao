import { isExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import * as schema from '@daoyuan/database/workshop/schema';
import { runFailurePhase, serializeFailure } from '@daoyuan/monitoring/failure-phase';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { rethrowWorkshopProfileMutationRollback, runProfileTransaction, unwrapMutationDecision } from './profile-transaction';

describe('Workshop profile transaction failure diagnostics', () => {
  it('preserves an explicit capability rejection across rollback and exposes a failed rollback', async () => {
    const denied = new WorkshopIdentityError('FORBIDDEN', 'Capability required');
    const client = new Client();
    const query = vi.spyOn(client, 'query').mockResolvedValue({ rows: [] } as never);
    const database = drizzle(client, { schema });
    const rollBack = () => runProfileTransaction(database, async () => unwrapMutationDecision({
      status: 'rollback', error: denied,
    }));
    const rejection = await rollBack().catch((error: unknown) => error);
    expect(isExpectedRejection(rejection)).toBe(true);
    await expect(Promise.reject(rejection).catch(rethrowWorkshopProfileMutationRollback)).rejects.toBe(denied);

    query.mockResolvedValueOnce({ rows: [] } as never).mockRejectedValueOnce(new Error('rollback failed'));
    const failure = await rollBack().catch((error: unknown) => error);
    expect(failure).toMatchObject({ cause: { message: 'rollback failed' } });
    expect(isExpectedRejection(failure)).toBe(false);
  });

  it('keeps the callback query and phase when Drizzle rollback also fails', async () => {
    const privateAccountId = '123456789012345678';
    const queryFailure = Object.assign(new Error('connection reset while reading'), {
      code: 'ECONNRESET', syscall: 'read',
    });
    const rollbackFailure = new Error('Client has encountered a connection error and is not queryable');
    const client = new Client();
    vi.spyOn(client, 'query')
      .mockResolvedValueOnce({ rows: [] } as never)
      .mockRejectedValueOnce(queryFailure)
      .mockRejectedValueOnce(rollbackFailure);
    const database = drizzle(client, { schema });

    const failure = await runProfileTransaction(database, (transaction) => runFailurePhase(
      'profile_callback', () => transaction.execute(sql`select ${privateAccountId}::text`),
    )).catch((error: unknown) => error);

    expect(readWorkshopFailurePhase(failure)).toMatchObject({
      phase: 'profile_callback', classification: 'network_connection', code: 'ECONNRESET',
    });
    expect(serializeFailure(failure)).toMatchObject({
      message: expect.stringContaining('rollback'),
      cause: { message: rollbackFailure.message },
      origin: {
        message: expect.stringContaining('select $1::text'),
        cause: { message: queryFailure.message, properties: { code: 'ECONNRESET', syscall: 'read' } },
      },
    });
    expect(JSON.stringify(serializeFailure(failure))).not.toContain(privateAccountId);
  });

  it('records profile preparation before an unphased callback error is replaced by rollback', async () => {
    const original = Object.assign(new Error('identity query failed'), { code: '08006' });
    const client = new Client();
    vi.spyOn(client, 'query')
      .mockResolvedValueOnce({ rows: [] } as never)
      .mockRejectedValueOnce(new Error('rollback connection unavailable'));
    const database = drizzle(client, { schema });

    const failure = await runProfileTransaction(database, async () => {
      throw original;
    }).catch((error: unknown) => error);

    expect(readWorkshopFailurePhase(failure)).toMatchObject({
      phase: 'profile_prepare', classification: 'database_connection', code: '08006',
    });
    expect(serializeFailure(failure)).toMatchObject({
      origin: { message: original.message, properties: { code: '08006' } },
    });
  });

  it.each([undefined, null, new Error('callback rejected')])(
    'preserves the original thrown value after a successful rollback: %s', async (original) => {
      const client = new Client();
      vi.spyOn(client, 'query').mockResolvedValue({ rows: [] } as never);
      const database = drizzle(client, { schema });

      await expect(runProfileTransaction(database, async () => {
        throw original;
      })).rejects.toBe(original);
    },
  );

  it('keeps a failed BEGIN in profile preparation without running the callback', async () => {
    const connectionFailure = Object.assign(new Error('begin failed'), { code: '08006' });
    const client = new Client();
    vi.spyOn(client, 'query').mockRejectedValueOnce(connectionFailure);
    const database = drizzle(client, { schema });
    let callbackRan = false;

    const failure = await runProfileTransaction(database, async () => {
      callbackRan = true;
    }).catch((error: unknown) => error);

    expect(callbackRan).toBe(false);
    expect(readWorkshopFailurePhase(failure)).toMatchObject({
      phase: 'profile_prepare', classification: 'database_connection',
    });
    expect(serializeFailure(failure)).toMatchObject({
      cause: { message: connectionFailure.message },
    });
  });

  it.each([false, true])(
    'labels failure after a successful callback as commit, including failed rollback: %s', async (rollbackFails) => {
      const commitFailure = Object.assign(new Error('commit rejected'), { code: '40001' });
      const rollbackFailure = Object.assign(new Error('rollback connection unavailable'), { code: '08006' });
      const client = new Client();
      const query = vi.spyOn(client, 'query')
        .mockResolvedValueOnce({ rows: [] } as never)
        .mockRejectedValueOnce(commitFailure);
      if (rollbackFails) query.mockRejectedValueOnce(rollbackFailure);
      else query.mockResolvedValueOnce({ rows: [] } as never);
      const database = drizzle(client, { schema });

      const failure = await runProfileTransaction(database, async () => 'ready to commit')
        .catch((error: unknown) => error);

      expect(readWorkshopFailurePhase(failure)).toMatchObject({
        phase: 'transaction_commit',
        classification: rollbackFails ? 'database_connection' : 'database_serialization',
      });
      expect(serializeFailure(failure)).toMatchObject({
        cause: { message: rollbackFails ? rollbackFailure.message : commitFailure.message },
      });
    },
  );
});
