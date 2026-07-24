import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readEnvExample(relativePath: string): Map<string, string> {
  const source = readFileSync(resolve(process.cwd(), relativePath), 'utf8');
  return new Map(source.split(/\r?\n/u).flatMap((line) => {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u);
    return match ? [[match[1], match[2]]] : [];
  }));
}

describe('environment examples', () => {
  it('keeps repository tooling secrets in a root local template', () => {
    const env = readEnvExample('.env.example');

    expect(env.get('DAOYUAN_OPENAI_API_KEY')).toBe('');
    expect(env.get('DAOYUAN_OPENAI_BASE_URL')).toBe('');
    expect(env.get('DAOYUAN_OPENAI_MODEL')).toBe('');
    expect(env.get('DAOYUAN_OPENAI_REASONING_EFFORT')).toBe('xhigh');
  });

  it('documents the complete local Wiki runtime and zone topology', () => {
    const env = readEnvExample('apps/wiki/.env.example');

    for (const key of [
      'VERCEL_ENV',
      'DAOYUAN_AUTH_ORIGIN',
      'DAOYUAN_DISCORD_CLIENT_ID',
      'DAOYUAN_DISCORD_CLIENT_SECRET',
      'DAOYUAN_AUTH_SESSION_SECRET',
      'APPLAUSE_IP_HMAC_SECRET',
      'KV_REST_API_URL',
      'KV_REST_API_TOKEN',
      'NEXT_PUBLIC_SITE_URL',
      'NEXT_PUBLIC_CANONICAL_ORIGIN',
      'NEXT_PUBLIC_LEGACY_ORIGINS',
      'APPLAUSE_ALLOWED_ORIGINS',
      'DAOYUAN_ENABLE_AGENT_FRIENDLY',
      'DAOYUAN_WORKSHOP_ZONE_ENABLED',
      'WORKSHOP_ZONE_ORIGIN',
      'DAOYUAN_SCRIPTS_ZONE_ENABLED',
      'SCRIPTS_ZONE_ORIGIN',
      'BLOB_READ_WRITE_TOKEN',
    ]) {
      expect(env.has(key)).toBe(true);
    }
    expect(env.get('DAOYUAN_AUTH_ORIGIN')).toBe('http://127.0.0.1:3000');
    expect(env.get('NEXT_PUBLIC_SITE_URL')).toBe('http://127.0.0.1:3000');
    expect(env.get('WORKSHOP_ZONE_ORIGIN')).toBe('http://127.0.0.1:3001');
    expect(env.get('SCRIPTS_ZONE_ORIGIN')).toBe('http://127.0.0.1:3002');
    for (const secret of [
      'DAOYUAN_DISCORD_CLIENT_SECRET',
      'DAOYUAN_AUTH_SESSION_SECRET',
      'APPLAUSE_IP_HMAC_SECRET',
      'KV_REST_API_TOKEN',
      'BLOB_READ_WRITE_TOKEN',
    ]) {
      expect(env.get(secret)).toBe('');
    }
    expect(env.get('DAOYUAN_WORKSHOP_ZONE_ENABLED')).toBe('false');
    expect(env.get('DAOYUAN_SCRIPTS_ZONE_ENABLED')).toBe('false');
  });

  it('keeps Workshop and Scripts samples on the local three-zone origins', () => {
    const workshop = readEnvExample('apps/workshop/.env.example');
    const scripts = readEnvExample('apps/scripts/.env.example');

    expect(workshop.get('PUBLIC_SITE_ORIGIN')).toBe('http://127.0.0.1:3000');
    expect(workshop.get('VERCEL_ENV')).toBe('development');
    expect(workshop.get('DAOYUAN_AUTH_ORIGIN')).toBe('http://127.0.0.1:3000');
    for (const key of [
      'DAOYUAN_AUTH_SESSION_SECRET',
      'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
      'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
      'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
      'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
      'DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID',
      'STORAGE_PREVIEW_DATABASE_URL',
      'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED',
      'STORAGE_PROD_DATABASE_URL',
      'STORAGE_PROD_DATABASE_URL_UNPOOLED',
      'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
      'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
      'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
      'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
      'CRON_SECRET',
      'DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET',
      'DAOYUAN_WORKSHOP_PREVIEW_PROTECTION_BYPASS_SECRET',
    ]) {
      expect(workshop.get(key)).toBe('');
    }
    expect(workshop.get('WORKSHOP_PREVIEW_MAINTENANCE_ORIGIN')).toBe(
      'https://preview.workshop.daoyuan.mayuworld.com',
    );
    expect(scripts.get('NEXT_PUBLIC_SITE_URL')).toBe('http://127.0.0.1:3000');
    expect(scripts.get('NEXT_PUBLIC_CANONICAL_ORIGIN')).toBe('http://127.0.0.1:3000');
    expect(scripts.get('NEXT_PUBLIC_SCRIPT_APP_ORIGIN')).toBe('http://127.0.0.1:3000');
    expect(scripts.get('NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN')).toBe('http://127.0.0.1:3002');
    expect(scripts.get('CLOUDFLARE_ZONE_ID')).toBe('');
    expect(workshop.get('DAOYUAN_WORKSHOP_ZONE_ENABLED')).toBe('false');
    expect(scripts.get('DAOYUAN_SCRIPTS_ZONE_ENABLED')).toBe('false');
  });
});
