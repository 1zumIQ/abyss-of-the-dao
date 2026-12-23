/**
 * The workspaces pnpm-workspace.yaml names, for every tool that lists them or
 * asks which one owns a path. Lint loads it, so it imports only Node modules.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** The `packages` patterns of a pnpm-workspace.yaml text: a directory or `<parent>/*`. */
export function workspacePatterns(manifest) {
  const block = manifest.match(/^packages:\n((?:[ \t]+-[^\n]*\n)+)/mu)?.[1] ?? '';
  return [...block.matchAll(/-\s*['"]?([^'"\n]+?)['"]?\s*$/gmu)].map((match) => match[1]);
}

export function readWorkspacePatterns(repoRoot = defaultRepoRoot) {
  return workspacePatterns(readFileSync(path.join(repoRoot, 'pnpm-workspace.yaml'), 'utf8'));
}

/** Repository-relative workspace directories, sorted. */
export function listWorkspaceDirs(repoRoot = defaultRepoRoot) {
  return readWorkspacePatterns(repoRoot).flatMap((pattern) => {
    if (!pattern.endsWith('/*')) return [pattern];
    const parent = pattern.slice(0, -2);
    const absoluteParent = path.join(repoRoot, parent);
    if (!existsSync(absoluteParent)) return [];
    return readdirSync(absoluteParent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`);
  })
    .filter((dir) => existsSync(path.join(repoRoot, dir, 'package.json')))
    .sort();
}

/**
 * The workspace directory that contains a repository-relative POSIX path, the
 * directory itself included, or `.` for paths outside every workspace, such as
 * `playwright.config.ts`.
 */
export function workspaceOf(relativePath, repoRoot = defaultRepoRoot, patterns = readWorkspacePatterns(repoRoot)) {
  const segments = relativePath.split('/');
  for (const pattern of patterns) {
    const parts = pattern.split('/');
    if (segments.length < parts.length) continue;
    const candidate = parts.map((part, index) => (part === '*' ? segments[index] : part));
    if (!candidate.every((part, index) => part === segments[index])) continue;
    const dir = candidate.join('/');
    if (existsSync(path.join(repoRoot, dir, 'package.json'))) return dir;
  }
  return '.';
}
