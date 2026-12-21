import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { freezeWorkshopMigrationLineage, verifyPGliteCurrentLineage } from '@daoyuan/database/tooling/workshop/current-lineage-verifier';
import { runWorkshopMigrations } from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import { verifyWorkshopRemoteCatalog } from './remote-catalog-verifier';
import { readWorkshopRemoteDatabasePreflight } from './remote-preflight';
import { workshopDatabase } from './provision';

const localUrl = process.env.WORKSHOP_POSTGRES_TEST_URL;
const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
const rolePassword = randomUUID();
const neonRole = `tools_neon_${suffix}`;
const owner = 'workshop_owner';
const runtime = 'workshop_runtime';
const apiRoles = ['anon', 'authenticated', 'service_role'];
const databases = [`tools_neon_${suffix}`, `tools_app_${suffix}`];
const port = (client: Client) => ({
  query: (sql: string, values?: readonly unknown[]) => client.query(sql, values ? [...values] : undefined),
});

// Explicit opt-in, loopback-only, unique disposable databases. Never reads the
// application's environment files or connects to Preview/Production.
describe.skipIf(!localUrl)('Native PG17 administrative tooling', () => {
  let administrator: Client;
  let temporary: string;
  let lineage: Awaited<ReturnType<typeof freezeWorkshopMigrationLineage>>;
  let referenceCatalog: Awaited<ReturnType<typeof verifyPGliteCurrentLineage>>;
  const clients: Client[] = [];
  const createdDatabases: string[] = [];
  const createdRoles: string[] = [];

  async function connect(database: string, user?: string, applicationName?: string) {
    const url = new URL(localUrl!);
    url.pathname = `/${database}`;
    if (user !== undefined) {
      url.username = user;
      url.password = rolePassword;
    }
    const client = new Client({ connectionString: url.toString(),
      application_name: applicationName, connectionTimeoutMillis: 5_000, query_timeout: 10_000 });
    await client.connect();
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    const url = new URL(localUrl!);
    if (url.hostname !== '127.0.0.1') throw new Error('Native tooling tests require a disposable loopback PG17 server');
    administrator = new Client({ connectionString: localUrl, connectionTimeoutMillis: 5_000 });
    await administrator.connect();
    const version = await administrator.query("SELECT current_setting('server_version_num')::int AS version");
    expect(version.rows[0].version).toBeGreaterThanOrEqual(170_000);
    expect(version.rows[0].version).toBeLessThan(180_000);
    for (const name of [neonRole, ...apiRoles]) {
      await administrator.query(`CREATE ROLE ${name} LOGIN PASSWORD '${rolePassword}'`);
      createdRoles.push(name);
    }
    for (const [index, name] of databases.entries()) {
      await administrator.query(`CREATE DATABASE ${name}${index === 0 ? ` OWNER ${neonRole}` : ''}`);
      createdDatabases.push(name);
    }
    const bootstrap = await connect(databases[1]!);
    await bootstrap.query('CREATE SCHEMA auth; CREATE TABLE auth.users(id integer)');
    await bootstrap.query(await readFile(new URL('./supabase-role-grants.sql', import.meta.url), 'utf8'));
    createdRoles.push(owner, runtime);
    for (const name of [owner, runtime]) {
      await administrator.query(`ALTER ROLE ${name} PASSWORD '${rolePassword}'`);
    }
    temporary = await mkdtemp(join(tmpdir(), 'workshop-postgres-tools-'));
    lineage = await freezeWorkshopMigrationLineage(join(temporary, 'lineage'));
    referenceCatalog = await verifyPGliteCurrentLineage(lineage);
    for (const [index, database] of databases.entries()) {
      const migrationRole = index === 0 ? neonRole : owner;
      const client = await connect(database, migrationRole);
      await runWorkshopMigrations(port(client), {
        expectedDatabaseName: database, plan: lineage.plan,
        ...(index === 1 ? { migrationRole } : {}),
      });
    }
  });

  afterAll(async () => {
    await Promise.all(clients.map(client => client.end()));
    try {
      for (const name of createdDatabases) await administrator.query(`DROP DATABASE ${name} WITH (FORCE)`);
      for (const name of createdRoles) await administrator.query(`DROP ROLE ${name}`);
    } finally {
      await administrator?.end();
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  });

  it('verifies both targets and leaves their applied migrations unchanged', async () => {
    for (const [index, database] of databases.entries()) {
      const migrationRole = index === 0 ? neonRole : owner;
      const client = await connect(database, migrationRole);
      const target = {
        host: '127.0.0.1', port: Number(new URL(localUrl!).port), database, role: migrationRole,
      };
      const input = { expectedDatabaseName: database, plan: lineage.plan,
        ...(index === 1 ? { migrationRole } : {}) };
      expect((await runWorkshopMigrations(port(client), input)).applied).toEqual([]);
      const runtimeClient = index === 1 ? await connect(database, runtime) : null;
      if (runtimeClient) await runtimeClient.query('BEGIN; SELECT 1');
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const preflight = await readWorkshopRemoteDatabasePreflight(port(client), {
        target: index === 0 ? 'preview' : 'production', expectedDatabaseName: database, requiredAccess: 'read-only',
      });
      expect(preflight.data.journal.entryCount).toBe(lineage.plan.length);
      if (runtimeClient) {
        // PostgreSQL redacts other roles' activity. Hidden transactions are
        // unknown, not evidence that the database is quiescent.
        expect(preflight.data.activity.unobservableClientConnections).toBeGreaterThan(0);
        await runtimeClient.query('ROLLBACK');
      }
      const evidence = await verifyWorkshopRemoteCatalog(port(client), {
        target: index === 0 ? 'preview' : 'production', expectedDatabaseName: database,
        expectedRole: migrationRole, supabaseCandidate: index === 1,
        requiredAccess: 'read-only', referenceCatalog, plan: lineage.plan,
      });
      expect(evidence.data.differenceCount).toBe(0);
      await client.query('ROLLBACK');
      if (index === 1) {
        const connection = new URL(localUrl!);
        connection.username = migrationRole;
        connection.password = rolePassword;
        connection.pathname = `/${database}`;
        const file = join(temporary, 'candidate.env');
        await writeFile(file, `STORAGE_PROD_DATABASE_URL_UNPOOLED=${connection}\n`
          + `STORAGE_PROD_DATABASE_TARGET='${JSON.stringify(target)}'\n`);
        // `daoyuan db preflight` reads only the selected file, never parent PG* variables.
        const context = {
          workspaceRoot: process.cwd(),
          repositoryRoot: process.cwd(),
          environment: { DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: file,
            PGHOST: 'wrong-parent-host', PGUSER: 'wrong-parent-role' },
          log: () => undefined,
          signal: new AbortController().signal,
        };
        const config = await workshopDatabase.connection('production', 'preflight', context);
        const report = await workshopDatabase.preflight('production', config);
        const catalog = await workshopDatabase.verifyRemote('production', config);
        for (const result of [report, catalog]) {
          expect(result).toMatchObject({
            schemaVersion: 2,
            data: { databaseName: database, roleName: migrationRole, connectionTarget: target },
          });
          const evidenceJson = JSON.stringify(result);
          expect(evidenceJson).not.toContain('postgresql://');
          expect(evidenceJson).not.toContain(rolePassword);
        }
        expect(catalog).toMatchObject({ data: { differenceCount: 0, migrationCount: lineage.plan.length } });
      }
    }
  });

  it('provisioned roles allow application writes while denying DDL and Data API access', async () => {
    const database = databases[1]!;
    const application = await connect(database, runtime);
    const profileId = '01900000-0000-7000-8000-000000000001';
    // Exercise migrated business types, functions, constraints, and triggers.
    await application.query(`INSERT INTO public.workshop_publisher_profiles
      (profile_id, discord_subject_key, publisher_id, last_known_username, last_known_display_name)
      VALUES ($1, $2, $3, 'writer', 'Migration Writer')`,
    [profileId, `dsk_v1_${'a'.repeat(64)}`, `pub_v1_${'a'.repeat(32)}`]);
    await application.query('UPDATE public.workshop_publisher_profiles SET last_known_username = $1 WHERE profile_id = $2',
      ['writer-updated', profileId]);
    expect((await application.query(`SELECT last_known_username, public_display_name
      FROM public.workshop_publisher_profiles WHERE profile_id = $1`, [profileId])).rows)
      .toEqual([{ last_known_username: 'writer-updated', public_display_name: 'Migration Writer' }]);
    await expect(application.query('CREATE TABLE public.workshop_forbidden(id integer)')).rejects.toMatchObject({ code: '42501' });
    await expect(application.query('ALTER TABLE public.workshop_publisher_profiles ADD COLUMN forbidden text')).rejects.toMatchObject({ code: '42501' });
    await expect(application.query('DELETE FROM drizzle.__workshop_migrations')).rejects.toMatchObject({ code: '42501' });
    await expect(application.query('SELECT * FROM auth.users')).rejects.toMatchObject({ code: '42501' });
    for (const role of apiRoles) {
      const api = await connect(database, role);
      await expect(api.query('SELECT * FROM public.workshop_publisher_profiles')).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('rolls back a failed migration and rejects a concurrent runner on another connection', async () => {
    const database = databases[1]!;
    const client = await connect(database, owner, 'workshop-tools-lock-test');
    const controller = await connect(database, owner);
    const competitor = await connect(database, owner);
    const extra = {
      tag: '20261016000000_expand_tools_probe', phase: 'expand' as const,
      folderMillis: lineage.plan.at(-1)!.folderMillis + 1, hash: 'a'.repeat(64),
    };
    await expect(runWorkshopMigrations(port(client), {
      expectedDatabaseName: database, migrationRole: owner,
      plan: [...lineage.plan, { ...extra, statements: ['CREATE TABLE public.workshop_rollback_probe(id integer)', 'SELECT 1 / 0'] }],
    })).rejects.toMatchObject({ code: 'migration-execution-failed' });
    expect((await client.query("SELECT to_regclass('public.workshop_rollback_probe') AS relation")).rows[0].relation).toBeNull();
    expect((await runWorkshopMigrations(port(client), {
      expectedDatabaseName: database, migrationRole: owner, plan: lineage.plan,
    })).applied).toEqual([]);

    // A test-owned barrier holds runner A inside its real transaction while B
    // competes for the migration mutex. No private mutex key is duplicated.
    await controller.query('SELECT pg_advisory_lock(91, 17)');
    const running = runWorkshopMigrations(port(client), {
      expectedDatabaseName: database, migrationRole: owner,
      plan: [...lineage.plan, { ...extra, statements: ['SELECT pg_advisory_xact_lock(91, 17)'] }],
    });
    try {
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt += 1) {
        const activity = await controller.query("SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = 'workshop-tools-lock-test' AND wait_event = 'advisory') AS waiting");
        waiting = activity.rows[0].waiting;
        if (!waiting) await setTimeout(10);
      }
      expect(waiting).toBe(true);
      await expect(runWorkshopMigrations(port(competitor), {
        expectedDatabaseName: database, migrationRole: owner, plan: lineage.plan,
      })).rejects.toMatchObject({ code: 'lock-unavailable' });
    } finally {
      await controller.query('SELECT pg_advisory_unlock(91, 17)');
      await running;
    }
  });
});
