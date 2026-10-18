import { inspect } from 'node:util';

import { afterEach, beforeEach, vi } from 'vitest';

type ConsoleLevel = 'error' | 'warn';

interface UnexpectedConsoleCall {
  args: readonly unknown[];
  level: ConsoleLevel;
}

const originalConsole = {
  error: console.error.bind(console),
  warn: console.warn.bind(console),
} satisfies Record<ConsoleLevel, (...args: unknown[]) => void>;

let unexpectedCalls: UnexpectedConsoleCall[] = [];
let restoreConsole: (() => void) | undefined;

function formatConsoleArgument(value: unknown): string {
  return typeof value === 'string'
    ? value
    : inspect(value, { breakLength: 120, depth: 4 });
}

function recordUnexpectedConsole(level: ConsoleLevel, args: readonly unknown[]): void {
  unexpectedCalls.push({ args, level });
  originalConsole[level](...args);
}

beforeEach(() => {
  unexpectedCalls = [];
  const errorSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    recordUnexpectedConsole('error', args);
  });
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    recordUnexpectedConsole('warn', args);
  });
  restoreConsole = () => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  };
});

afterEach(() => {
  const calls = unexpectedCalls;
  unexpectedCalls = [];
  restoreConsole?.();
  restoreConsole = undefined;

  if (calls.length === 0) return;
  const details = calls.map(({ args, level }) => (
    `[console.${level}] ${args.map(formatConsoleArgument).join(' ')}`
  ));
  throw new Error([
    'Unexpected console warning or error output.',
    ...details,
    'Capture and assert intentional output in the owning test.',
  ].join('\n'));
});
