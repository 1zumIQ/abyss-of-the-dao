/**
 * One task of `turbo run --dry=json`, as far as every reader needs it. CI's
 * planner and the local gates must read the same output the same way.
 */
export type TurboDryRunTask = Readonly<{
  taskId: string;
  command: string;
  dependencies: readonly string[];
  dependents: readonly string[];
}>;

/** Turbo keeps a task without a package script in the graph only to carry its hash. */
export function isScriptless(task: Pick<TurboDryRunTask, 'command'>): boolean {
  return task.command === '<NONEXISTENT>';
}

/** Whether the run was asked for this task: it runs a script and no other task in the run depends on it. */
export function isRequestedRoot(task: Pick<TurboDryRunTask, 'command' | 'dependents'>): boolean {
  return !isScriptless(task) && task.dependents.length === 0;
}
