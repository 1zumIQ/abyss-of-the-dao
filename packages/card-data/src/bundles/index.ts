import type { DirectoryRowIssue, WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { cardBundles } from '@daoyuan/content/workshop-identity';
import { directoryLines, directoryLookup } from '../card-source/directory';
import { directoryRows } from './generated';

export { bundleUid, cardBundles, builtinDlcs } from '@daoyuan/content/workshop-identity';
export { directoryControllerUids, directoryUids, migrationTitlesByCoreVersion } from './generated';

const listedRows = Object.values(directoryRows).flat();
const lookup = directoryLookup(new Set(listedRows.map(([name]) => name)));
const listed = new Set<number>(listedRows.map(([, uid]) => uid));

/** Require each original label exactly once in the effective, possibly edited body. */
function matchDirectoryRows(kind: WorkshopDirectory, lines: readonly string[]) {
  const positions = new Map<string, number[]>();
  for (let index = 0; index < lines.length; index++) {
    const matches = lookup(lines[index]!);
    if (!matches) continue;
    for (const name of matches) {
      const found = positions.get(name);
      if (found) found.push(index);
      else positions.set(name, [index]);
    }
  }
  const rules = new Map<number, number[]>();
  const issues: DirectoryRowIssue[] = [];
  for (const [name, uid] of directoryRows[kind]) {
    const found = positions.get(name) ?? [];
    if (found.length === 1 && !rules.has(found[0]!)) rules.set(found[0]!, [uid]);
    else issues.push({ name, lines: found.map(index => index + 1) });
  }
  return { rules, issues };
}

/** Every row that keeps `compileDirectory` from filtering this body, in directory order. */
export function directoryRowIssues(kind: WorkshopDirectory, body: string): readonly DirectoryRowIssue[] {
  return matchDirectoryRows(kind, directoryLines(body)).issues;
}

/** Null when any row is missing or repeated. */
export function compileDirectory(kind: WorkshopDirectory, body: string) {
  return compileDirectoryWithIssues(kind, body).filter;
}

/** A failed compilation already identified the rows the caller needs to explain. */
export function compileDirectoryWithIssues(kind: WorkshopDirectory, body: string) {
  const lines = directoryLines(body);
  const { rules, issues } = matchDirectoryRows(kind, lines);
  if (issues.length) return { filter: null, issues };

  // A heading disappears only when all nonblank content below it is controlled.
  // Include nested sections, stopping at the next heading of equal or higher rank.
  for (const [index, line] of lines.entries()) {
    const depth = /^\s*(#+)/u.exec(line)?.[1]?.length;
    if (!depth) continue;
    const members: number[] = [];
    for (let i = index + 1; i < lines.length; i++) {
      const text = lines[i]!.trim();
      if (!text) continue;
      const childDepth = /^#+/u.exec(text)?.[0].length;
      if (childDepth && childDepth <= depth) break;
      if (childDepth) continue;
      const row = rules.get(i);
      if (!row) {
        members.length = 0;
        break;
      }
      members.push(...row);
    }
    if (members.length) rules.set(index, members);
  }

  // Keep contiguous local text as a slice of the original, including its separators.
  const segments: { text: string; any: number[] | undefined }[] = [];
  let start = 0;
  for (let i = 0; i < lines.length;) {
    const any = rules.get(i);
    let end = start + lines[i++]!.length;
    while (!any && i < lines.length && !rules.has(i)) end += lines[i++]!.length;
    segments.push({ text: body.slice(start, end), any });
    start = end;
  }
  const filter = (enabled: ReadonlySet<number> | ReadonlyMap<number, unknown>) => {
    const kept: string[] = [];
    const active = (uid: number) => enabled.has(uid);
    for (const segment of segments) {
      const { text, any } = segment;
      if (any && !any.some(active)) continue;
      kept.push(kept.length || segment === segments[0] ? text : text.replace(/^(?:\r\n|[\r\n\u2028\u2029])/u, ''));
    }
    return kept.join('');
  };
  return { filter, issues };
}

export function directoryChanged(version: string, installed: ReadonlySet<string>, enabled: ReadonlySet<number>) {
  return cardBundles(version).some(bundle => bundle.uids.some(uid =>
    listed.has(uid) && (!installed.has(bundle.packageId) || !enabled.has(uid))));
}
