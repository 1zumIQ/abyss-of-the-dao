import type { LocalPreviewSolverInputV1 } from './wire';

export type LocalPreviewSolverKernelV1 = Readonly<{
  solve(input: LocalPreviewSolverInputV1): Promise<unknown>;
  memoryByteLength(): number | null;
  /** Terminates the currently executing solve, when the kernel is isolated. */
  cancelCurrent?(): void;
  dispose?(): void;
}>;

export function createJsonLocalPreviewSolverKernelV1(input: Readonly<{
  solveJson(value: string): string;
  memoryByteLength?: () => number | null;
}>): LocalPreviewSolverKernelV1 {
  return Object.freeze({
    async solve(value) {
      const output = input.solveJson(JSON.stringify(value));
      return JSON.parse(output) as unknown;
    },
    memoryByteLength: input.memoryByteLength ?? (() => null),
  });
}
