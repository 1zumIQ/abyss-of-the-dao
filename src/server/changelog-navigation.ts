import 'server-only';

import rawChangelogData from '../gen/changelog.json';
import { CONCRETE_VERSION_KEYS, normalizeVersionKey, type VersionKey } from '../config/versions';
import { loadDatasetIndex } from './dataset';

type ChangelogCharacterReference = {
  name: string;
};

type ChangelogNavigationItem = {
  version: string;
  added?: ChangelogCharacterReference[];
  removed?: ChangelogCharacterReference[];
  updated?: ChangelogCharacterReference[];
};

export type ChangelogCharacterNavigationEntry = {
  version: VersionKey;
  name: string;
};

const changelogData = rawChangelogData as ChangelogNavigationItem[];

let changelogNavigationEntriesPromise: Promise<ChangelogCharacterNavigationEntry[]> | null = null;

export function getChangelogCharacterNavigationEntries(): Promise<ChangelogCharacterNavigationEntry[]> {
  changelogNavigationEntriesPromise ??= buildChangelogCharacterNavigationEntries();
  return changelogNavigationEntriesPromise;
}

async function buildChangelogCharacterNavigationEntries(): Promise<ChangelogCharacterNavigationEntry[]> {
  const candidates = collectChangelogCharacterNavigationCandidates();
  const versionNameSets = await getVersionNameSets(candidates);

  return candidates.filter((entry) => versionNameSets.get(entry.version)?.has(entry.name));
}

function collectChangelogCharacterNavigationCandidates(): ChangelogCharacterNavigationEntry[] {
  const entries: ChangelogCharacterNavigationEntry[] = [];
  const seen = new Set<string>();

  for (const item of changelogData) {
    const version = normalizeVersionKey(item.version);
    if (!version) continue;

    addChangelogEntries(entries, seen, version, item.added);

    const previousVersion = getPreviousVersionKey(version);
    if (previousVersion) {
      addChangelogEntries(entries, seen, previousVersion, item.removed);
    }

    addChangelogEntries(entries, seen, version, item.updated);
  }

  return entries;
}

function addChangelogEntries(
  entries: ChangelogCharacterNavigationEntry[],
  seen: Set<string>,
  version: VersionKey,
  characters: ChangelogCharacterReference[] | undefined,
) {
  for (const character of characters ?? []) {
    const name = character.name.trim();
    if (!name) continue;

    const key = `${version}\0${name}`;
    if (seen.has(key)) continue;

    seen.add(key);
    entries.push({ version, name });
  }
}

async function getVersionNameSets(entries: ChangelogCharacterNavigationEntry[]): Promise<Map<VersionKey, Set<string>>> {
  const versions = Array.from(new Set(entries.map((entry) => entry.version)));
  const versionNames = await Promise.all(versions.map(async (version) => {
    const index = await loadDatasetIndex(version);
    return [
      version,
      new Set(index.characters.map((character) => character.name)),
    ] as const;
  }));

  return new Map(versionNames);
}

function getPreviousVersionKey(version: VersionKey): VersionKey | undefined {
  const currentIndex = CONCRETE_VERSION_KEYS.indexOf(version);
  if (currentIndex <= 0) return undefined;
  return CONCRETE_VERSION_KEYS[currentIndex - 1];
}
