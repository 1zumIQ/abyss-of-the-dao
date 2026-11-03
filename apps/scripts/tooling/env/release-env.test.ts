// @vitest-environment node

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { readReleaseEnvValues, releaseEnvFileHints } from './release-env';

const KEY = 'DAOYUAN_RELEASE_ENV_TEST_VALUE';

describe('releaseEnvFileHints', () => {
  it('maps each channel to its scripts and workshop env files', () => {
    expect(releaseEnvFileHints('preview')).toEqual([
      'apps/scripts/.env.preview.local',
      'apps/workshop/.env.cloudflare.preview',
    ]);
    expect(releaseEnvFileHints('prod')).toEqual([
      'apps/scripts/.env.production.local',
      'apps/workshop/.env.cloudflare.production',
    ]);
  });
});

describe('readReleaseEnvValues', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('returns nothing when neither the environment nor an env file provides the key', () => {
    vi.stubEnv(KEY, '');
    expect(readReleaseEnvValues(KEY, ['/missing/scripts.env', '/missing/workshop.env']))
      .toEqual([]);
  });

  it('lists the environment first, then non-empty env file values in file order', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-env-'));
    try {
      const first = path.join(dir, 'a.env');
      const second = path.join(dir, 'b.env');
      const third = path.join(dir, 'c.env');
      fs.writeFileSync(first, `${KEY}=\n`);
      fs.writeFileSync(second, 'UNRELATED_KEY=value\n');
      fs.writeFileSync(third, `${KEY}=from-third\n`);
      vi.stubEnv(KEY, '');
      expect(readReleaseEnvValues(KEY, [first, second, third])).toEqual([
        { value: 'from-third', source: expect.stringContaining('c.env') },
      ]);

      fs.writeFileSync(second, `${KEY}=from-second\n`);
      vi.stubEnv(KEY, 'from-environment');
      expect(readReleaseEnvValues(KEY, [first, second, third])).toEqual([
        { value: 'from-environment', source: 'environment' },
        { value: 'from-second', source: expect.stringContaining('b.env') },
        { value: 'from-third', source: expect.stringContaining('c.env') },
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
