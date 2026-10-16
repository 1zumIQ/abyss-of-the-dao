import { describe, expect, it } from 'vitest';

import { createWorkshopCommandEnvironment, readWorkshopCommandEnvironment } from './run-workshop-command';

const connection = 'postgresql://workshop_owner:local-secret@database.example.com/postgres?sslmode=require';
const input = {
  STORAGE_PROD_DATABASE_URL_UNPOOLED: connection,
  STORAGE_PROD_DATABASE_TARGET: JSON.stringify({
    host: 'database.example.com', database: 'postgres', role: 'workshop_owner',
  }),
};

describe('Explicit database command environment', () => {
  it('keeps the existing command path unless a candidate file is explicitly selected', () => {
    expect(readWorkshopCommandEnvironment({ target: 'production', command: ['db:preflight:production'] }, {
      STORAGE_PROD_DATABASE_TARGET: input.STORAGE_PROD_DATABASE_TARGET,
    })).toBeNull();
    expect(() => readWorkshopCommandEnvironment({ target: 'production', command: ['db:preflight:production'] }, {
      DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: '',
    })).toThrow();
  });

  it('does not apply a production candidate to Preview or unrelated operations', () => {
    expect(() => createWorkshopCommandEnvironment({ target: 'preview', command: ['db:preflight:preview'] }, input, {}))
      .toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
    expect(() => createWorkshopCommandEnvironment({
      target: 'production', command: ['db:grant-admin', '--environment', 'preview', '--apply'],
    }, input, {})).toThrow('WORKSHOP_COMMAND_TARGET_MISMATCH');
    for (const script of ['db:migrate:preview', 'db:rebaseline:production', 'registry:adopt-current:production']) {
      expect(() => createWorkshopCommandEnvironment({ target: 'production', command: [script] }, input, {}))
        .toThrow('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');
    }
  });

  it('uses the selected file target without inheriting Preview or provider credentials', () => {
    const environment = createWorkshopCommandEnvironment({
      target: 'production', command: ['db:grant-admin', '--environment', 'production'],
    }, input, {
      PATH: '/usr/bin', STORAGE_PREVIEW_DATABASE_URL: 'existing-preview',
      PGHOST: 'wrong-host', PGUSER: 'wrong-role', VERCEL_TOKEN: 'provider-secret',
    });
    expect(environment.VERCEL_ENV).toBe('production');
    expect(environment.STORAGE_PROD_DATABASE_URL).toContain('database.example.com');
    expect(new URL(environment.STORAGE_PROD_DATABASE_URL!).searchParams.get('sslmode')).toBe('verify-full');
    expect(environment.STORAGE_PREVIEW_DATABASE_URL).toBeUndefined();
    expect(environment.PGHOST).toBeUndefined();
    expect(environment.PGUSER).toBeUndefined();
    expect(environment.VERCEL_TOKEN).toBeUndefined();
  });
});
