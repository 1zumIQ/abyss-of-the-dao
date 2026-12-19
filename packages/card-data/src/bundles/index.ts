import type { WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { bundledReleases } from '@daoyuan/content/workshop-identity';

export { bundleEntryId, bundleUid, bundleOwner, cardBundles, bundledReleases } from '@daoyuan/content/workshop-identity';
export const directoryUids = { factions: 24, characters: 36, immortalCharacters: 5 } as const;

/** Match unique row labels, scoped to a faction when it owns the section. */
export function compileDirectory(kind: WorkshopDirectory, body: string) {
  const lines = body.split('\n');
  const rules = new Map<number, number[]>();
  const partialRows = new Map<number, string>();
  function locate(match: (line: string, index: number) => boolean, uids: number[]) {
    const index = lines.findIndex(match);
    if (index < 0 || rules.has(index) || lines.some((line, i) => i !== index && match(line, i))) return -1;
    rules.set(index, uids);
    return index;
  }
  function memberRow(name: string, uid: number, start = -1, end = -1) {
    return locate((line, i) => i > start && (end < 0 || i < end) && line.trimStart().startsWith('-')
      && line.split(/[:：(（]/u, 1)[0]!.trimEnd().endsWith(name), [uid]);
  }
  for (const bundle of bundledReleases) {
    if (kind === 'factions' && bundle.factionSuffix) {
      const { uid, text } = bundle.factionSuffix;
      const index = locate(line => line.trimEnd().endsWith(text), [uid]);
      if (index < 0) return null;
      partialRows.set(index, lines[index]!.replace(text, ''));
    }
    if (kind === 'immortalCharacters') {
      if (bundle.immortalCharacters) {
        for (const [name, uid] of Object.entries(bundle.immortalCharacters)) {
          if (memberRow(name, uid) < 0) return null;
        }
      }
      continue;
    }
    if (kind === 'characters' && bundle.characters) {
      for (const [name, uid] of Object.entries(bundle.characters)) {
        if (memberRow(name, uid) < 0) return null;
      }
    }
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
        if (memberRow(name, uid, start, end) < 0) return null;
      }
    }
    if (kind === 'characters' && bundle.heading && locate(line => line.trim() === bundle.heading, children) < 0) return null;
  }
  // A shared section can lose its last row even when its faction stays in core.
  if (kind === 'characters') {
    let section = -1;
    let members: number[] = [];
    for (let i = 0; i <= lines.length; i++) {
      const line = lines[i]?.trim();
      if (line === undefined || line.startsWith('#')) {
        if (section >= 0 && members.length) rules.set(section, members);
        section = line?.startsWith('## ') && !rules.has(i) ? i : -1;
        members = [];
      } else if (section >= 0 && line) {
        const row = rules.get(i);
        if (row) members.push(...row);
        else section = -1;
      }
    }
  }
  // Compile once per effective body. Each generation evaluates only the mapped rows.
  const segments: { text: string; any?: number[]; disabled?: string | undefined }[] = [];
  let cursor = 0;
  for (const [i, any] of [...rules].sort(([a], [b]) => a - b)) {
    if (cursor < i) segments.push({ text: lines.slice(cursor, i).join('\n') });
    segments.push({ text: lines[i]!, any, disabled: partialRows.get(i) });
    cursor = i + 1;
  }
  if (cursor < lines.length) segments.push({ text: lines.slice(cursor).join('\n') });
  return (enabled: ReadonlySet<number> | ReadonlyMap<number, unknown>) => segments
    .map(({ text, any, disabled }) => !any || any.some(uid => enabled.has(uid)) ? text : disabled)
    .filter(text => text !== undefined).join('\n');
}

const unlisted = new Set<number>(bundledReleases.flatMap(bundle =>
  bundle.unlisted ? Object.values(bundle.unlisted) : []));

export function directoryChanged(version: string, installed: ReadonlySet<string>, enabled: ReadonlySet<number>) {
  return bundledReleases.some(bundle => bundle.version === version
    && (!installed.has(bundle.packageId) || bundle.uids.some(uid => !unlisted.has(uid) && !enabled.has(uid))));
}
