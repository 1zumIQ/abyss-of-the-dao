import 'server-only';

/**
 * The layout and path rules of an Agent's workspace: the Durable Object file
 * store its file tools read, which nothing the model calls can change.
 */

/** Where the SDK's trusted files sit in the workspace. */
export const AGENT_TRUSTED_ROOT = '/workspace/trusted';

/**
 * The file tools Think gives every Agent that a task may offer: they read and
 * search the workspace and change nothing.
 */
export const AGENT_WORKSPACE_READ_TOOLS: readonly string[] = Object.freeze(['read', 'ls', 'find', 'grep']);

/** Think's JavaScript tool, separate from the command container. */
export const AGENT_EXEC_TOOL = 'exec';

/** A normalized relative path, which cannot leave the directory it is joined to. */
export function agentWorkspaceRelativePath(path: string): string {
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.includes('\0'))) {
    throw new Error(`Refusing the Agent workspace path ${JSON.stringify(path)}`);
  }
  return path;
}

export function agentWorkspaceParent(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

export function agentWorkspaceFileMissing(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'ENOENT';
}

/** One file a workspace receives, by its path under the root it is written to. */
export type AgentWorkspaceFile = Readonly<{ path: string; content: string }>;
