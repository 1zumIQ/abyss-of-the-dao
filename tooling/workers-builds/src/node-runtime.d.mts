type WorkersBuildNodeRuntimeOptions = Readonly<{
  localRecovery?: boolean;
}>;

/** Fences a hosted build to the Node version pinned by the root package manifest. */
export declare function assertWorkersBuildNodeRuntime(
  monorepoRoot: string,
  options?: WorkersBuildNodeRuntimeOptions,
): void;
