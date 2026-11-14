import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listWorkspaceDirs } from '../module-boundaries/workspaces.ts';

/**
 * Each workspace registers the versioned codecs it owns in a
 * `frozen-fixtures.ts` file at its root (schema-evolution.md §7), so a change
 * to a codec's lineage registers it beside the code it changes. Paths are
 * project-relative production files of the workspace that declare a versioned
 * codec. `tests/schema-frozen-fixtures.test.ts` loads every declaration and
 * checks it against the codecs the sources actually declare.
 */
export const workspaceFrozenFixtureFile = 'frozen-fixtures.ts';

export type WorkspaceFrozenFixtures = {
  /** Codec owners, each with the lineages its tests decode from frozen literal bytes. */
  codecs?: Readonly<Record<string, string>>;
  /** Codec owners whose bytes never leave the build that writes them, each with the reason. */
  sameBuildExceptions?: Readonly<Record<string, string>>;
};

type LoadedFrozenFixtures = Readonly<{
  dir: string;
  fixtures: WorkspaceFrozenFixtures;
}>;

/** The declaration of every workspace that has one, following pnpm-workspace.yaml. */
export async function loadWorkspaceFrozenFixtures(repoRoot: string): Promise<LoadedFrozenFixtures[]> {
  const loaded: LoadedFrozenFixtures[] = [];
  for (const dir of listWorkspaceDirs(repoRoot)) {
    const file = path.join(repoRoot, dir, workspaceFrozenFixtureFile);
    if (!existsSync(file)) continue;
    const module = await import(pathToFileURL(file).href) as { default?: WorkspaceFrozenFixtures };
    if (!module.default || typeof module.default !== 'object') {
      throw new Error(`${dir}/${workspaceFrozenFixtureFile} must default-export its frozen-fixture registrations.`);
    }
    loaded.push({ dir, fixtures: module.default });
  }
  return loaded;
}
