export function workspacePatterns(manifest: string): string[];
export function readWorkspacePatterns(repoRoot?: string): string[];
export function listWorkspaceDirs(repoRoot?: string): string[];
export function workspaceOf(relativePath: string, repoRoot?: string, patterns?: readonly string[]): string;
