import { inspect } from 'node:util';

import { afterAll, afterEach, beforeEach, vi } from 'vitest';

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

function installConsoleGuards(): void {
  restoreConsole?.();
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
}

function failOnUnexpectedConsole(phase: string): void {
  const calls = unexpectedCalls;
  unexpectedCalls = [];
  if (calls.length === 0) return;
  const details = calls.map(({ args, level }) => (
    `[console.${level}] ${args.map(formatConsoleArgument).join(' ')}`
  ));
  throw new Error([
    'Unexpected console warning or error output.',
    `Captured ${phase}.`,
    ...details,
    'Capture and assert intentional output in the owning test.',
  ].join('\n'));
}

// Deferred React updates (next/link idle-callback visibility flips, Radix
// presence commits) land between tests or during teardown, when per-test spies
// would already be restored. Install the guards at setup load so warnings from
// test-file imports, inter-test gaps, and teardown are captured too. The
// per-test afterEach assertion fails the current test; the afterAll assertion
// catches output recorded since the last test. Spies are restored only after
// that final assertion, and beforeEach re-installs them in case test code
// restored mocks.
installConsoleGuards();

beforeEach(() => {
  installConsoleGuards();
});

afterEach(() => {
  failOnUnexpectedConsole('during the current test or since the previous one');
});

afterAll(() => {
  failOnUnexpectedConsole('during file teardown');
  restoreConsole?.();
  restoreConsole = undefined;
});
