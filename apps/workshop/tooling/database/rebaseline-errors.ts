import * as z from 'zod';

const safeErrorCodeSchema = z.string().regex(/^[A-Z0-9_]{2,96}$/u);

export type WorkshopRebaselineFailure = Readonly<{
  code: string;
  stage: string;
  causeCodes: readonly string[];
  mutationPerformed: boolean;
}>;

export function formatWorkshopRebaselineFailure(
  failure: WorkshopRebaselineFailure,
): string {
  const causes = failure.causeCodes.length === 0
    ? ''
    : `; causes=${failure.causeCodes.join(',')}`;
  return `${failure.code}; stage=${failure.stage}${causes}`;
}

function uniqueSafeCodes(codes: readonly string[]): readonly string[] {
  return Object.freeze([...new Set(codes.map(
    (code) => safeErrorCodeSchema.parse(code),
  ))].slice(0, 16));
}

function safeProviderCode(error: Error): string | null {
  if (!('code' in error) || typeof error.code !== 'string') return null;
  const providerCode = safeErrorCodeSchema.safeParse(`PROVIDER_${error.code}`);
  return providerCode.success ? providerCode.data : null;
}

export class WorkshopRebaselineError extends Error {
  readonly code: string;
  readonly causeCodes: readonly string[];
  readonly mutationPerformed: boolean;
  readonly stage: string;

  constructor(input: Readonly<{
    code: string;
    stage: string;
    causeCodes?: readonly string[];
    mutationPerformed?: boolean;
    cause?: unknown;
  }>) {
    const code = safeErrorCodeSchema.parse(input.code);
    super(code, input.cause === undefined ? undefined : { cause: input.cause });
    this.name = 'WorkshopRebaselineError';
    this.code = code;
    this.causeCodes = uniqueSafeCodes(input.causeCodes ?? []);
    this.stage = safeErrorCodeSchema.parse(input.stage);
    this.mutationPerformed = input.mutationPerformed ?? false;
  }
}

export function projectWorkshopRebaselineError(
  error: unknown,
  input: Readonly<{
    fallbackCode: string;
    schemaCode?: string;
  }>,
): WorkshopRebaselineFailure {
  if (error instanceof WorkshopRebaselineError) {
    return Object.freeze({
      code: error.code,
      stage: error.stage,
      causeCodes: error.causeCodes,
      mutationPerformed: error.mutationPerformed,
    });
  }
  if (error instanceof AggregateError) {
    const fallbackCode = safeErrorCodeSchema.parse(input.fallbackCode);
    const causeFailures = error.errors.map((cause) => (
      projectWorkshopRebaselineError(cause, {
        fallbackCode: 'UNCLASSIFIED_CAUSE',
        schemaCode: input.schemaCode,
      })
    ));
    const causeCodes = causeFailures.flatMap(
      (failure) => [failure.code, ...failure.causeCodes],
    );
    return Object.freeze({
      code: fallbackCode,
      stage: fallbackCode,
      causeCodes: uniqueSafeCodes(causeCodes),
      mutationPerformed: causeFailures.some(
        (failure) => failure.mutationPerformed,
      ),
    });
  }
  if (error instanceof z.ZodError) {
    const code = safeErrorCodeSchema.parse(
      input.schemaCode ?? 'OPERATOR_PROVIDER_RESULT_INVALID',
    );
    return Object.freeze({
      code,
      stage: code,
      causeCodes: Object.freeze([]),
      mutationPerformed: false,
    });
  }
  if (error instanceof Error) {
    const providerCode = safeProviderCode(error);
    if (providerCode !== null) {
      return Object.freeze({
        code: providerCode,
        stage: providerCode,
        causeCodes: Object.freeze([]),
        mutationPerformed: false,
      });
    }
    const messageCode = safeErrorCodeSchema.safeParse(error.message);
    if (messageCode.success) {
      return Object.freeze({
        code: messageCode.data,
        stage: messageCode.data,
        causeCodes: Object.freeze([]),
        mutationPerformed: false,
      });
    }
  }
  const fallbackCode = safeErrorCodeSchema.parse(input.fallbackCode);
  return Object.freeze({
    code: fallbackCode,
    stage: fallbackCode,
    causeCodes: Object.freeze([]),
    mutationPerformed: false,
  });
}

export function wrapWorkshopRebaselineError(
  error: unknown,
  input: Readonly<{
    code: string;
    stage?: string;
    mutationPerformed?: boolean;
  }>,
): WorkshopRebaselineError {
  if (error instanceof WorkshopRebaselineError) {
    if (!input.mutationPerformed || error.mutationPerformed) return error;
    return new WorkshopRebaselineError({
      code: error.code,
      stage: error.stage,
      causeCodes: error.causeCodes,
      mutationPerformed: true,
      cause: error,
    });
  }
  const projected = projectWorkshopRebaselineError(error, {
    fallbackCode: input.code,
  });
  return new WorkshopRebaselineError({
    code: input.code,
    stage: input.stage ?? input.code,
    causeCodes: uniqueSafeCodes([projected.code, ...projected.causeCodes]),
    mutationPerformed:
      input.mutationPerformed ?? projected.mutationPerformed,
    cause: error,
  });
}

export async function withWorkshopRebaselineStage<T>(
  input: Readonly<{
    code: string;
    stage?: string;
    mutationPerformed?: boolean;
  }>,
  action: () => T | Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw wrapWorkshopRebaselineError(error, input);
  }
}

export function throwWorkshopRebaselineOperationError(
  operationError: unknown | undefined,
  cleanupErrors: readonly unknown[],
  input: Readonly<{
    code: string;
    stage?: string;
    mutationPerformed?: boolean;
  }>,
): void {
  if (operationError === undefined && cleanupErrors.length === 0) return;
  if (cleanupErrors.length === 0) {
    throw wrapWorkshopRebaselineError(operationError, input);
  }

  const primary = operationError === undefined
    ? null
    : wrapWorkshopRebaselineError(operationError, input);
  const causes = operationError === undefined
    ? [...cleanupErrors]
    : [operationError, ...cleanupErrors];
  const aggregate = new AggregateError(
    causes,
    safeErrorCodeSchema.parse(input.code),
  );
  const primaryProjection = operationError === undefined
    ? null
    : projectWorkshopRebaselineError(operationError, {
        fallbackCode: 'UNCLASSIFIED_OPERATION_CAUSE',
      });
  const cleanupCodes = cleanupErrors.flatMap((cleanupError) => {
    const cleanupProjection = projectWorkshopRebaselineError(cleanupError, {
      fallbackCode: 'UNCLASSIFIED_CLEANUP_CAUSE',
    });
    return [cleanupProjection.code, ...cleanupProjection.causeCodes];
  });
  throw new WorkshopRebaselineError({
    code: primary?.code ?? input.code,
    stage: primary?.stage ?? input.stage ?? input.code,
    causeCodes: uniqueSafeCodes([
      ...(primaryProjection === null
        ? []
        : [primaryProjection.code, ...primaryProjection.causeCodes]),
      ...cleanupCodes,
    ]),
    mutationPerformed:
      input.mutationPerformed === true
      || primary?.mutationPerformed === true,
    cause: aggregate,
  });
}
