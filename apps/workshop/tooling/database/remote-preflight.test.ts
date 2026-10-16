import { describe, expect, it, vi } from 'vitest';

import {
  readWorkshopRemoteDatabasePreflight,
  type WorkshopRemoteDatabasePreflightSession,
} from './remote-preflight';

const hash = 'a'.repeat(64);

function session(
  overrides: Readonly<{
    database?: string;
    serverVersionNum?: string;
    tableCount?: string;
    transactionReadOnly?: 'off' | 'on';
  }> = {},
): WorkshopRemoteDatabasePreflightSession {
  return {
    query: vi.fn(async (text: string) => {
      if (text.includes('clock_timestamp()')) {
        return {
          rows: [{
            observedAt: '2026-07-28T10:11:12.123Z',
            serverVersion: '17.10',
            serverVersionNum: overrides.serverVersionNum ?? '170010',
            currentDatabase: overrides.database ?? 'workshop_preview',
            currentRole: 'workshop_owner',
            currentSchema: 'public',
            inRecovery: false,
            transactionReadOnly: overrides.transactionReadOnly ?? 'off',
            hasPublicUsage: true,
            hasPublicCreate: true,
            hasDatabaseCreate: true,
            currentRoleOwnsDatabase: true,
            publicAclEntryCount: '2',
            defaultAclEntryCount: '1',
          }],
        };
      }
      if (text.includes('"journalExists"')) {
        return {
          rows: [{
            journalExists: true,
            workshopTableCount: overrides.tableCount ?? '2',
            workshopObjectCount: '43',
          }],
        };
      }
      if (text.includes('FROM drizzle.__workshop_migrations')) {
        return {
          rows: [
            { id: '1', hash, createdAt: '1785000000000' },
            { id: '2', hash: 'b'.repeat(64), createdAt: '1785000000001' },
          ],
        };
      }
      if (text.includes('relation.relname AS "tableName"')) {
        return {
          rows: [
            { tableName: 'workshop_publication_attempts' },
            { tableName: 'workshop_registry_publication_requests' },
          ],
        };
      }
      if (text.includes('GROUP BY status')) {
        return {
          rows: [
            { status: 'pending', count: '1' },
            { status: 'running', count: '2' },
          ],
        };
      }
      if (text.includes('pg_stat_activity')) {
        return {
          rows: [{
            otherClientConnections: '3',
            nonIdleClientConnections: '1',
            openTransactions: '0',
            unobservableClientConnections: '0',
          }],
        };
      }
      if (text.includes('count(*)::text AS "count"')) {
        return { rows: [{ count: '7' }] };
      }
      throw new Error(`Unexpected query: ${text}`);
    }),
  };
}

describe('Workshop remote database preflight', () => {
  it('reports observed role identity without requiring a Neon project label', async () => {
    const evidence = await readWorkshopRemoteDatabasePreflight(session(), {
      target: 'production', expectedDatabaseName: 'workshop_preview',
    });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.data.providerProjectId).toBeNull();
    expect(evidence.data.roleName).toBe('workshop_owner');
  });

  it('returns structured identities, journal, rows, statuses, and activity', async () => {
    const evidence = await readWorkshopRemoteDatabasePreflight(session(), {
      target: 'preview',
      expectedDatabaseName: 'workshop_preview',
      providerProjectId: 'project-preview-1',
    });

    expect(evidence).toEqual({
      schemaVersion: 2,
      data: expect.objectContaining({
        target: 'preview',
        providerProjectId: 'project-preview-1',
        observedAt: '2026-07-28T10:11:12.123Z',
        databaseName: 'workshop_preview',
        serverVersion: '17.10',
        serverVersionNum: '170010',
        journal: {
          exists: true,
          entryCount: 2,
          waterline: {
            id: '2',
            hash: 'b'.repeat(64),
            createdAt: '1785000000001',
          },
        },
        catalog: {
          workshopTableCount: 2,
          workshopObjectCount: 43,
          publicAclEntryCount: 2,
          defaultAclEntryCount: 1,
        },
        activity: {
          otherClientConnections: 3,
          nonIdleClientConnections: 1,
          openTransactions: 0,
          unobservableClientConnections: 0,
        },
      }),
    });
    expect(evidence.data.rowCounts).toEqual([
      { table: 'workshop_publication_attempts', count: '7' },
      { table: 'workshop_registry_publication_requests', count: '7' },
    ]);
    expect(evidence.data.statusCounts).toHaveLength(2);
  });

  it.each([
    { database: 'other_database' },
    { serverVersionNum: '160009' },
    { serverVersionNum: '180000' },
  ])('fails closed when the target identity differs', async (overrides) => {
    await expect(readWorkshopRemoteDatabasePreflight(session(overrides), {
      target: 'preview',
      expectedDatabaseName: 'workshop_preview',
      providerProjectId: 'project-preview-1',
    })).rejects.toThrow('WORKSHOP_REMOTE_PREFLIGHT_TARGET_MISMATCH');
  });

  it('accepts a read-only target only for an explicit owned-fence read', async () => {
    const readOnlySession = session({ transactionReadOnly: 'on' });
    const input = {
      target: 'preview' as const,
      expectedDatabaseName: 'workshop_preview',
      providerProjectId: 'project-preview-1',
    };

    await expect(readWorkshopRemoteDatabasePreflight(
      readOnlySession,
      input,
    )).rejects.toThrow('WORKSHOP_REMOTE_PREFLIGHT_TARGET_MISMATCH');
    await expect(readWorkshopRemoteDatabasePreflight(
      readOnlySession,
      { ...input, requiredAccess: 'read-only' },
    )).resolves.toEqual(expect.objectContaining({ schemaVersion: 2 }));
  });

  it('rejects invalid provider identity and catalog count drift before reporting', async () => {
    await expect(readWorkshopRemoteDatabasePreflight(session(), {
      target: 'preview',
      expectedDatabaseName: 'workshop_preview',
      providerProjectId: 'project/unsafe',
    })).rejects.toThrow();
    await expect(readWorkshopRemoteDatabasePreflight(session({ tableCount: '3' }), {
      target: 'preview',
      expectedDatabaseName: 'workshop_preview',
      providerProjectId: 'project-preview-1',
    })).rejects.toThrow('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  });

  it('never embeds a connection URL or credential value in evidence', async () => {
    const evidence = JSON.stringify(await readWorkshopRemoteDatabasePreflight(
      session(),
      {
        target: 'preview',
        expectedDatabaseName: 'workshop_preview',
        providerProjectId: 'project-preview-1',
      },
    ));

    expect(evidence).not.toContain('postgresql://');
    expect(evidence).not.toContain('password');
    expect(evidence).not.toContain('secret');
  });
});
