import { expect, vi } from 'vitest';

const WORKFLOW_RUNTIME_ERROR_MESSAGE = '[Workflow] Error while running workflow';

interface ExpectedWorkflowRuntimeError {
  errorName: string;
  stackMessage: string;
}

/**
 * Keeps an expected Local World failure quiet while proving that the runtime
 * emitted exactly the terminal error the negative-path test requested.
 * Unexpected console errors still flow to the test runner.
 */
export async function withExpectedWorkflowRuntimeError<Result>(
  expected: ExpectedWorkflowRuntimeError,
  operation: () => Promise<Result>,
): Promise<Result> {
  const reportUnexpectedError = console.error;
  const errorSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (args[0] !== WORKFLOW_RUNTIME_ERROR_MESSAGE) {
      reportUnexpectedError(...args);
    }
  });

  try {
    const result = await operation();
    expect(errorSpy).toHaveBeenCalledOnce();
    const call = errorSpy.mock.calls[0] as readonly unknown[] | undefined;
    const message = call?.[0];
    const metadata = call?.[1];
    expect(message).toBe(WORKFLOW_RUNTIME_ERROR_MESSAGE);
    if (typeof metadata !== 'object' || metadata === null) {
      throw new TypeError('Expected Workflow runtime error metadata');
    }
    const error = metadata as Record<string, unknown>;
    expect(error.errorCode).toBe('USER_ERROR');
    expect(error.errorName).toBe(expected.errorName);
    expect(error.errorStack).toBeTypeOf('string');
    expect(error.errorStack).toContain(expected.stackMessage);
    return result;
  } finally {
    errorSpy.mockRestore();
  }
}
