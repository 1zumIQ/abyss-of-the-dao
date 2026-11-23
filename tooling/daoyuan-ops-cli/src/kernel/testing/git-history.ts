import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

function git(repository: string, arguments_: readonly string[]): string {
  return execFileSync('git', [...identity, ...arguments_], { cwd: repository, encoding: 'utf8' }).trim();
}

/** A git repository in `repository` whose `commit` writes and removes files and returns the new commit's SHA. */
export function gitHistory(repository: string) {
  git(repository, ['init', '--quiet', '--initial-branch=main']);
  return {
    async commit(files: Readonly<Record<string, string>>, removed: readonly string[] = []): Promise<string> {
      for (const path of removed) await rm(join(repository, path));
      for (const [path, contents] of Object.entries(files)) {
        await mkdir(dirname(join(repository, path)), { recursive: true });
        await writeFile(join(repository, path), contents);
      }
      git(repository, ['add', '--all']);
      git(repository, ['commit', '--quiet', '--allow-empty', '--message', 'change']);
      return git(repository, ['rev-parse', 'HEAD']);
    },
  };
}
