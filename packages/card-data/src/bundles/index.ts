import type { WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { bundledReleases } from '@daoyuan/content/workshop-identity';

export { bundleEntryId, bundleUid, bundleOwner, cardBundles, bundledReleases } from '@daoyuan/content/workshop-identity';
export const directoryUids = { factions: 24, characters: 36 } as const;

/** Match rows only inside their own section. Other prose may mention the same people. */
export function compileDirectory(kind: WorkshopDirectory, body: string) {
  const lines = body.split('\n');
  const rules = new Map<number, number[]>();
  function locate(match: (line: string, index: number) => boolean, uids: number[]) {
    const index = lines.findIndex(match);
    if (index < 0 || rules.has(index) || lines.some((line, i) => i !== index && match(line, i))) return -1;
    rules.set(index, uids);
    return index;
  }
  for (const bundle of bundledReleases) {
    const children: number[] = [];
    for (const faction of bundle.factions) {
      if (kind === 'factions') {
        if (locate(line => line.trimStart().startsWith('- ' + faction.name + ':'), [faction.uid]) < 0) return null;
        continue;
      }
      const members = Object.values(faction.characters);
      children.push(...members);
      const start = locate(line => line.trim().split(/\s+/u, 2).join(' ') === '## ' + faction.name, members);
      if (start < 0) return null;
      const end = lines.findIndex((line, i) => i > start && line.trimStart().startsWith('#'));
      for (const [name, uid] of Object.entries(faction.characters)) {
        if (locate((line, i) => i > start && (end < 0 || i < end) && line.trimStart().startsWith('-')
          && line.split(/[:：]/u, 1)[0]!.includes(name), [uid]) < 0) return null;
      }
    }
    if (kind === 'characters' && 'heading' in bundle && locate(line => line.trim() === bundle.heading, children) < 0) return null;
  }
  // Compile once per effective body. Each generation evaluates only the mapped rows.
  const segments: { text: string; any?: number[] }[] = [];
  let cursor = 0;
  for (const [i, any] of [...rules].sort(([a], [b]) => a - b)) {
    if (cursor < i) segments.push({ text: lines.slice(cursor, i).join('\n') });
    segments.push({ text: lines[i]!, any });
    cursor = i + 1;
  }
  if (cursor < lines.length) segments.push({ text: lines.slice(cursor).join('\n') });
  return (enabled: ReadonlySet<number> | ReadonlyMap<number, unknown>) => segments
    .filter(({ any }) => !any || any.some(uid => enabled.has(uid)))
    .map(({ text }) => text).join('\n');
}

export function directoryChanged(version: string, installed: ReadonlySet<string>, enabled: ReadonlySet<number>) {
  return bundledReleases.some(bundle => bundle.version === version
    && (!installed.has(bundle.packageId) || bundle.uids.some(uid => !enabled.has(uid))));
}
