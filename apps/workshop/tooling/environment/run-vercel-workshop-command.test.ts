import { describe, expect, it, vi } from 'vitest';

import {
  createIsolatedVercelCliEnvironment,
  createVercelEnvironmentRunArguments,
  parseWorkshopVercelEnvironmentCommand,
  runWorkshopVercelEnvironmentCommand,
} from './run-vercel-workshop-command';

describe('Workshop isolated Vercel environment runner', () => {
  it('accepts one exact environment and a non-option pnpm script', () => {
    expect(parseWorkshopVercelEnvironmentCommand([
      'production',
      'db:preflight:production',
    ])).toEqual({
      target: 'production',
      command: ['db:preflight:production'],
    });
    expect(parseWorkshopVercelEnvironmentCommand([
      'preview',
      'db:grant-admin',
      '--environment',
      'preview',
      '--target',
      '018f62aa-9c44-7d31-89d0-12c0a635b522',
    ])).toEqual({
      target: 'preview',
      command: [
        'db:grant-admin',
        '--environment',
        'preview',
        '--target',
        '018f62aa-9c44-7d31-89d0-12c0a635b522',
      ],
    });
  });

  it.each([
    { arguments_: [] },
    { arguments_: ['development', 'db:preflight:production'] },
    { arguments_: ['production'] },
    { arguments_: ['production', '--shell-command'] },
  ])('rejects an unsafe command shape %#', ({ arguments_ }) => {
    expect(() => parseWorkshopVercelEnvironmentCommand(arguments_)).toThrow(
      'Expected preview|production followed by one Workshop pnpm script',
    );
  });

  it('runs pnpm from the Workshop root after isolated remote env injection', () => {
    const command = parseWorkshopVercelEnvironmentCommand([
      'production',
      'registry:adopt-current:production',
      '--apply',
    ]);
    const arguments_ = createVercelEnvironmentRunArguments(
      command,
      '/tmp/isolated-workshop-link',
    );

    expect(arguments_.slice(0, 8)).toEqual([
      'env',
      'run',
      '--cwd',
      '/tmp/isolated-workshop-link',
      '--environment',
      'production',
      '--',
      'pnpm',
    ]);
    expect(arguments_).toContain('--dir');
    expect(arguments_.slice(-2)).toEqual([
      'registry:adopt-current:production',
      '--apply',
    ]);
  });

  it('removes parent application and provider variables before remote injection', () => {
    expect(createIsolatedVercelCliEnvironment({
      HOME: '/Users/operator',
      PATH: '/usr/local/bin:/usr/bin',
      HTTPS_PROXY: 'http://127.0.0.1:8080',
      NODE_ENV: 'development',
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING: 'preview-value',
      POSTGRES_URL: 'preview-database',
      BLOB_READ_WRITE_TOKEN: 'preview-blob',
      VERCEL_ENV: 'preview',
      VERCEL_TOKEN: 'must-not-reach-the-command',
      TURBO_TOKEN: 'must-not-reach-the-command',
      OPENAI_API_KEY: 'must-not-reach-the-command',
    })).toEqual({
      HOME: '/Users/operator',
      PATH: '/usr/local/bin:/usr/bin',
      HTTPS_PROXY: 'http://127.0.0.1:8080',
      NODE_ENV: 'development',
    });
  });

  it('copies only the project link and always removes the isolated directory', () => {
    const events: string[] = [];
    const run = vi.fn((
      _executable: string,
      _arguments: readonly string[],
      _options: unknown,
    ) => ({ status: 0 }));
    const status = runWorkshopVercelEnvironmentCommand(
      parseWorkshopVercelEnvironmentCommand([
        'preview',
        'db:preflight:preview',
      ]),
      {
        createTemporaryDirectory: (prefix) => {
          events.push(`temporary:${prefix}`);
          return '/tmp/isolated-workshop-link';
        },
        createDirectory: (pathname) => {
          events.push(`directory:${pathname}`);
        },
        copyFile: (source, destination) => {
          events.push(`copy:${source}:${destination}`);
        },
        removeDirectory: (pathname) => {
          events.push(`remove:${pathname}`);
        },
        run,
      },
    );

    expect(status).toBe(0);
    expect(events[0]).toContain('daoyuan-workshop-vercel-env-');
    expect(events).toContain(
      'directory:/tmp/isolated-workshop-link/.vercel',
    );
    expect(events.some((event) => (
      event.endsWith(
        'apps/workshop/.vercel/project.json'
        + ':/tmp/isolated-workshop-link/.vercel/project.json',
      )
    ))).toBe(true);
    expect(events.at(-1)).toBe('remove:/tmp/isolated-workshop-link');
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0]?.[0]).toBe('vercel');
  });

  it('removes the isolated directory when Vercel cannot start', () => {
    const removeDirectory = vi.fn();

    expect(() => runWorkshopVercelEnvironmentCommand(
      parseWorkshopVercelEnvironmentCommand([
        'production',
        'db:preflight:production',
      ]),
      {
        createTemporaryDirectory: () => '/tmp/isolated-workshop-link',
        createDirectory: vi.fn(),
        copyFile: vi.fn(),
        removeDirectory,
        run: () => ({
          error: new Error('provider CLI unavailable'),
          status: null,
        }),
      },
    )).toThrow('provider CLI unavailable');
    expect(removeDirectory).toHaveBeenCalledExactlyOnceWith(
      '/tmp/isolated-workshop-link',
    );
  });

  it('preserves both command and cleanup failures', () => {
    const operationError = new Error('provider CLI unavailable');
    const cleanupError = new Error('isolated directory cleanup failed');

    let failure: unknown;
    try {
      runWorkshopVercelEnvironmentCommand(
        parseWorkshopVercelEnvironmentCommand([
          'preview',
          'db:preflight:preview',
        ]),
        {
          createTemporaryDirectory: () => '/tmp/isolated-workshop-link',
          createDirectory: vi.fn(),
          copyFile: vi.fn(),
          removeDirectory: () => {
            throw cleanupError;
          },
          run: () => ({ error: operationError, status: null }),
        },
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure).toMatchObject({
      message: 'WORKSHOP_VERCEL_ENVIRONMENT_COMMAND_AND_CLEANUP_FAILED',
      errors: [operationError, cleanupError],
    });
  });
});
