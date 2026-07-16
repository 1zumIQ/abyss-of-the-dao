import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadProjectRuntimeEnv,
  shouldLoadDevelopmentEnvFiles,
} from './runtime-env-loader';

describe('runtime env loader mode', () => {
  it('always uses Next production env semantics for production builds', () => {
    expect(shouldLoadDevelopmentEnvFiles('production-build', {})).toBe(false);
    expect(shouldLoadDevelopmentEnvFiles('production-build', { VERCEL_ENV: 'development' })).toBe(false);
  });

  it('loads production files even when the parent process uses NODE_ENV=test', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-env-production-'));
    const variable = 'DAOYUAN_RUNTIME_ENV_LOADER_FIXTURE';
    const previousValue = process.env[variable];
    const previousNodeEnv = process.env.NODE_ENV;
    const mutableEnvironment = process.env as Record<string, string | undefined>;
    fs.writeFileSync(path.join(projectDir, '.env.production'), `${variable}=production\n`);
    fs.writeFileSync(path.join(projectDir, '.env.test'), `${variable}=test\n`);

    try {
      mutableEnvironment.NODE_ENV = 'test';
      delete mutableEnvironment[variable];
      const result = loadProjectRuntimeEnv('production-build', projectDir);

      expect(result.loadedEnvFiles.map((file) => file.path)).toContain('.env.production');
      expect(result.loadedEnvFiles.map((file) => file.path)).not.toContain('.env.test');
      expect(process.env[variable]).toBe('production');
      expect(process.env.NODE_ENV).toBe('test');
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
      if (previousValue === undefined) delete mutableEnvironment[variable];
      else mutableEnvironment[variable] = previousValue;
      if (previousNodeEnv === undefined) delete mutableEnvironment.NODE_ENV;
      else mutableEnvironment.NODE_ENV = previousNodeEnv;
    }
  });

  it('uses injected deployment env in Vercel and development files locally', () => {
    expect(shouldLoadDevelopmentEnvFiles('provider-test', {})).toBe(true);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'development' })).toBe(true);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'preview' })).toBe(false);
    expect(shouldLoadDevelopmentEnvFiles('provider-test', { VERCEL_ENV: 'production' })).toBe(false);
  });

  it('preserves variables injected after an earlier forced load', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-env-reload-'));
    const fileVariable = 'DAOYUAN_RUNTIME_ENV_RELOAD_FILE_FIXTURE';
    const injectedVariable = 'DAOYUAN_RUNTIME_ENV_RELOAD_INJECTED_FIXTURE';
    const previousFileValue = process.env[fileVariable];
    const previousInjectedValue = process.env[injectedVariable];
    const mutableEnvironment = process.env as Record<string, string | undefined>;

    try {
      fs.writeFileSync(path.join(projectDir, '.env.production'), `${fileVariable}=first\n`);
      delete mutableEnvironment[fileVariable];
      delete mutableEnvironment[injectedVariable];
      loadProjectRuntimeEnv('production-build', projectDir);
      expect(process.env[fileVariable]).toBe('first');

      mutableEnvironment[injectedVariable] = 'deployment-secret';
      fs.writeFileSync(path.join(projectDir, '.env.production'), `${fileVariable}=second\n`);
      loadProjectRuntimeEnv('production-build', projectDir);

      expect(process.env[fileVariable]).toBe('second');
      expect(process.env[injectedVariable]).toBe('deployment-secret');
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
      if (previousFileValue === undefined) delete mutableEnvironment[fileVariable];
      else mutableEnvironment[fileVariable] = previousFileValue;
      if (previousInjectedValue === undefined) delete mutableEnvironment[injectedVariable];
      else mutableEnvironment[injectedVariable] = previousInjectedValue;
    }
  });
});
