import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadProjectRuntimeEnv,
  readProjectRuntimeEnv,
  shouldLoadDevelopmentEnvFiles,
} from './runtime-env-loader';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('runtime env loader mode', () => {
  it('always uses Next production env semantics for production builds', () => {
    expect(shouldLoadDevelopmentEnvFiles('production-build', {})).toBe(false);
    expect(shouldLoadDevelopmentEnvFiles('production-build', { VERCEL_ENV: 'development' })).toBe(false);
  });

  it('loads production files even when the parent process uses NODE_ENV=test', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-env-production-'));
    const variable = 'DAOYUAN_RUNTIME_ENV_LOADER_FIXTURE';
    fs.writeFileSync(path.join(projectDir, '.env.production'), `${variable}=production\n`);
    fs.writeFileSync(path.join(projectDir, '.env.test'), `${variable}=test\n`);

    try {
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv(variable, undefined);
      const result = loadProjectRuntimeEnv('production-build', projectDir);

      expect(result.loadedEnvFiles.map((file) => file.path)).toContain('.env.production');
      expect(result.loadedEnvFiles.map((file) => file.path)).not.toContain('.env.test');
      expect(process.env[variable]).toBe('production');
      expect(process.env.NODE_ENV).toBe('test');
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('uses injected deployment env in Vercel and development files locally', () => {
    expect(shouldLoadDevelopmentEnvFiles('provider-test', {})).toBe(true);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'development' })).toBe(true);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'preview' })).toBe(false);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'production' })).toBe(false);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', {
      DAOYUAN_ENVIRONMENT: 'preview',
    })).toBe(false);
  });

  it('preserves variables injected after an earlier forced load', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-env-reload-'));
    const fileVariable = 'DAOYUAN_RUNTIME_ENV_RELOAD_FILE_FIXTURE';
    const injectedVariable = 'DAOYUAN_RUNTIME_ENV_RELOAD_INJECTED_FIXTURE';

    try {
      fs.writeFileSync(path.join(projectDir, '.env.production'), `${fileVariable}=first\n`);
      vi.stubEnv(fileVariable, undefined);
      vi.stubEnv(injectedVariable, undefined);
      loadProjectRuntimeEnv('production-build', projectDir);
      expect(process.env[fileVariable]).toBe('first');

      vi.stubEnv(injectedVariable, 'deployment-secret');
      fs.writeFileSync(path.join(projectDir, '.env.production'), `${fileVariable}=second\n`);
      loadProjectRuntimeEnv('production-build', projectDir);

      expect(process.env[fileVariable]).toBe('second');
      expect(process.env[injectedVariable]).toBe('deployment-secret');
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });
});

describe('readProjectRuntimeEnv', () => {
  it('matches the @next/env production load without mutating process.env', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-env-read-'));
    const prefix = 'DAOYUAN_RUNTIME_ENV_READ';
    try {
      fs.writeFileSync(path.join(projectDir, '.env.production.local'), `${prefix}_A=local\n`);
      fs.writeFileSync(path.join(projectDir, '.env.production'), [
        `${prefix}_A=production`,
        `${prefix}_B=\${${prefix}_A}-b`,
        `${prefix}_C=\${${prefix}_MISSING:-fallback}`,
        `${prefix}_D=file`,
        `${prefix}_E=\\$literal`,
      ].join('\n'));
      fs.writeFileSync(path.join(projectDir, '.env.development'), `${prefix}_F=development\n`);
      const names = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => `${prefix}_${name}`);
      for (const name of names) vi.stubEnv(name, undefined);
      vi.stubEnv(`${prefix}_D`, 'injected');

      const snapshot = readProjectRuntimeEnv('production-build', projectDir, { ...process.env });
      expect(names.some((name) => name !== `${prefix}_D` && process.env[name] !== undefined)).toBe(false);
      expect(snapshot.loadedEnvFiles).toEqual(['.env.production.local', '.env.production']);

      loadProjectRuntimeEnv('production-build', projectDir);
      for (const name of names) expect(snapshot.environment[name]).toBe(process.env[name]);
      expect(snapshot.environment[`${prefix}_B`]).toBe('local-b');
      expect(snapshot.environment[`${prefix}_D`]).toBe('injected');
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
