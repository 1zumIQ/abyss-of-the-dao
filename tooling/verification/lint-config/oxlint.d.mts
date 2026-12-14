export type OxlintOverride = Readonly<{
  files: readonly string[];
  excludeFiles?: readonly string[];
  rules: Readonly<Record<string, unknown>>;
}>;

export type OxlintConfig = Readonly<{
  overrides: readonly OxlintOverride[];
  jsPlugins: ReadonlyArray<Readonly<{ name: string; specifier: string }>>;
}> & Readonly<Record<string, unknown>>;

export function workspaceOf(relativePath: string, repoRoot?: string, patterns?: readonly string[]): string;
export function readWorkspaceOverrides(dir: string, repoRoot?: string): OxlintOverride[];
export function composeOxlintConfig(workspaces: Iterable<string>, repoRoot?: string, sharedConfig?: string): OxlintConfig;
export function withOxlintConfig<T>(
  options: Readonly<{ paths: readonly string[]; repoRoot?: string; directory?: string }>,
  run: (config: string) => T,
): T;
