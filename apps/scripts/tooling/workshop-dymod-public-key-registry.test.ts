import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV,
  resolveWorkshopDymodPublicKeyRegistry,
  workshopDymodPublicKeyRegistryEnvFileHints,
} from './workshop-dymod-public-key-registry';

const REGISTRY_KEY = WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV;

describe('workshopDymodPublicKeyRegistryEnvFileHints', () => {
  it('maps each channel to its scripts and workshop env files', () => {
    expect(workshopDymodPublicKeyRegistryEnvFileHints('preview')).toEqual([
      'apps/scripts/.env.preview.local',
      'apps/workshop/.env.cloudflare.preview',
    ]);
    expect(workshopDymodPublicKeyRegistryEnvFileHints('prod')).toEqual([
      'apps/scripts/.env.production.local',
      'apps/workshop/.env.cloudflare.production',
    ]);
  });
});

describe('resolveWorkshopDymodPublicKeyRegistry', () => {
  const originalEnvValue = process.env[REGISTRY_KEY];

  afterEach(() => {
    if (originalEnvValue === undefined) {
      delete process.env[REGISTRY_KEY];
    } else {
      process.env[REGISTRY_KEY] = originalEnvValue;
    }
  });

  it('returns undefined when no env file provides the registry', () => {
    expect(resolveWorkshopDymodPublicKeyRegistry('preview', [
      '/missing/scripts.env',
      '/missing/workshop.env',
    ])).toBeUndefined();
  });

  it('prefers the first existing file that defines the key', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dymod-registry-'));
    try {
      const first = path.join(dir, 'a.env');
      const second = path.join(dir, 'b.env');
      fs.writeFileSync(first, 'UNRELATED_KEY=value\n');
      fs.writeFileSync(second, `${REGISTRY_KEY}=from-second\n`);
      expect(resolveWorkshopDymodPublicKeyRegistry('preview', [first, second])).toEqual({
        value: 'from-second',
        source: expect.any(String),
      });

      fs.writeFileSync(first, `${REGISTRY_KEY}=from-first\n`);
      expect(resolveWorkshopDymodPublicKeyRegistry('preview', [first, second])).toEqual({
        value: 'from-first',
        source: expect.stringContaining('a.env'),
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips empty values and falls through to the next file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dymod-registry-'));
    try {
      const first = path.join(dir, 'a.env');
      const second = path.join(dir, 'b.env');
      fs.writeFileSync(first, `${REGISTRY_KEY}=\n`);
      fs.writeFileSync(second, `${REGISTRY_KEY}=from-second\n`);
      expect(resolveWorkshopDymodPublicKeyRegistry('preview', [first, second])).toEqual({
        value: 'from-second',
        source: expect.stringContaining('b.env'),
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lets an explicit environment variable win over env files', () => {
    process.env[REGISTRY_KEY] = 'from-environment';
    expect(resolveWorkshopDymodPublicKeyRegistry('preview', [
      '/missing/scripts.env',
    ])).toEqual({
      value: 'from-environment',
      source: 'environment',
    });
  });
});
