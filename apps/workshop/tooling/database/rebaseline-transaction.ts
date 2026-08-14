import {
  throwWorkshopRebaselineOperationError,
  withWorkshopRebaselineStage,
} from './rebaseline-errors';

export type WorkshopRebaselineTransactionSession = Readonly<{
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<Readonly<{ rows: readonly unknown[] }>>;
}>;

export async function withWorkshopRebaselineTransaction<Result>(
  session: WorkshopRebaselineTransactionSession,
  input: Readonly<{
    code: string;
    mutationPerformed?: boolean;
  }>,
  action: () => Result | Promise<Result>,
): Promise<Result> {
  await withWorkshopRebaselineStage({
    code: `${input.code}_BEGIN_FAILED`,
    mutationPerformed: input.mutationPerformed,
  }, () => session.query('BEGIN'));

  let result: Result | undefined;
  let operationError: unknown;
  try {
    result = await action();
    await session.query('COMMIT');
  } catch (error) {
    operationError = error;
  }
  if (operationError !== undefined) {
    const rollbackErrors: unknown[] = [];
    try {
      await session.query('ROLLBACK');
    } catch (error) {
      rollbackErrors.push(error);
    }
    throwWorkshopRebaselineOperationError(operationError, rollbackErrors, {
      code: input.code,
      mutationPerformed: input.mutationPerformed,
    });
  }
  return result as Result;
}

export async function withWorkshopRebaselineRollback<Result>(
  session: WorkshopRebaselineTransactionSession,
  input: Readonly<{
    code: string;
    mutationPerformed?: boolean;
  }>,
  action: () => Result | Promise<Result>,
): Promise<Result> {
  await withWorkshopRebaselineStage({
    code: `${input.code}_BEGIN_FAILED`,
    mutationPerformed: input.mutationPerformed,
  }, () => session.query('BEGIN'));

  let result: Result | undefined;
  let operationError: unknown;
  try {
    result = await action();
  } catch (error) {
    operationError = error;
  }
  const rollbackErrors: unknown[] = [];
  try {
    await session.query('ROLLBACK');
  } catch (error) {
    rollbackErrors.push(error);
  }
  throwWorkshopRebaselineOperationError(operationError, rollbackErrors, input);
  return result as Result;
}
