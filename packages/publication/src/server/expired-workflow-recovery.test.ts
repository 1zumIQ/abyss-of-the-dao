import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import * as schema from '@daoyuan/database/workshop/schema';
import {
  configureWorkshopServerObservability,
  reportWorkshopServerFailure,
} from '@daoyuan/workshop-observability/server';

import { createWorkshopPublicationRecoveryService } from './expired-workflow-recovery';

const candidate = {
  kind: 'eligible' as const,
  requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37105',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
  workflowRunId: 'publication-019b1022-8a8e-7a86-96e8-3d458ac37102',
  generation: 1,
  recoveryAttemptCount: 0,
  recoveryClaimedAt: null,
};

beforeAll(() => configureWorkshopServerObservability());
afterEach(() => vi.restoreAllMocks());

describe('Publication recovery transaction diagnostics', () => {
  it.each(['read', 'claim'] as const)(
    'retains the %s failure and failed rollback in the operational report', async (operation) => {
      const queryFailure = Object.assign(new Error('connection reset during recovery'), {
        code: 'ECONNRESET',
      });
      const rollbackFailure = new Error('connection unavailable during rollback');
      const client = new Client();
      vi.spyOn(client, 'query')
        .mockResolvedValueOnce({ rows: [] } as never)
        .mockRejectedValueOnce(queryFailure)
        .mockRejectedValueOnce(rollbackFailure);
      const database = drizzle(client, { schema });
      const recovery = createWorkshopPublicationRecoveryService(
        'preview', (execute) => execute(database),
      );
      const run = () => operation === 'read'
        ? recovery.readExpiredHead()
        : recovery.claimExpired(candidate);
      const failure = await run().catch((error: unknown) => error);

      const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const report = reportWorkshopServerFailure(failure, 'cloudflare-worker', {
        boundary: 'scheduled',
        subsystem: 'publication',
        operation: 'recover_expired_workflow',
        retryable: true,
      }, 'preview');

      expect(report?.error).toMatchObject({
        phase: `publication_recovery_${operation}`,
        classification: 'network_connection',
        code: 'ECONNRESET',
      });
      expect(output).toHaveBeenCalledOnce();
      const serialized = String(output.mock.calls[0]?.[0]);
      expect(JSON.parse(serialized)).toMatchObject({
        exception: {
          message: expect.stringContaining('rollback'),
          cause: { message: rollbackFailure.message },
          origin: {
            message: expect.stringContaining('select'),
            properties: { params: '[Redacted]' },
            cause: { message: queryFailure.message, properties: { code: 'ECONNRESET' } },
          },
        },
      });
      // These values were bound in the actual recovery query, not SQL source.
      expect(serialized).not.toContain('release_published');
      expect(serialized).not.toContain('params:preview');
    },
  );
});
