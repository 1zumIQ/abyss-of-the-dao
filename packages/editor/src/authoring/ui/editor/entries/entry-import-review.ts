import type { TavernJsonImportPreview } from '@daoyuan/editor/domain/tavern-json-import';
import { deriveTavernWorldbookImportDisplayName } from '@daoyuan/editor/domain/kinds';

type ImportIssue = TavernJsonImportPreview['issues'][number];
type ImportCandidate = TavernJsonImportPreview['entries'][number];

/** How one source entry converts: as is, with changes to check, or not at all. */
export type TavernImportRowStatus = 'ready' | 'converted' | 'not-imported';

export type TavernImportRow = Readonly<{
  /** The JSON pointer of the source object; '' is the whole file. */
  path: string;
  /** The converted entry, or null for issues outside every importable entry. */
  candidate: ImportCandidate | null;
  status: TavernImportRowStatus;
  issues: readonly ImportIssue[];
}>;

/** The source object an issue belongs to: the one whose pointer is its path or a prefix of it, else the whole file. */
function issueOwner(sourcePaths: ReadonlySet<string>, path: string): string {
  for (let end = path.length; end > 0; end = path.lastIndexOf('/', end - 1)) {
    const prefix = path.slice(0, end);
    if (sourcePaths.has(prefix)) return prefix;
  }
  return '';
}

function statusOf(issues: readonly ImportIssue[]): TavernImportRowStatus {
  if (issues.some(({ severity }) => severity === 'error')) return 'not-imported';
  return issues.length > 0 ? 'converted' : 'ready';
}

/**
 * One row per source object in file order, when it converted or has issues,
 * then one row for issues of the whole file. Any error blocks the whole
 * import, so no row has a candidate then.
 */
export function tavernImportReviewRows(preview: TavernJsonImportPreview): readonly TavernImportRow[] {
  const sourcePaths = new Set(preview.sourcePaths);
  const byOwner = new Map<string, ImportIssue[]>();
  for (const issue of preview.issues) {
    const owner = issueOwner(sourcePaths, issue.path);
    const list = byOwner.get(owner);
    if (list) list.push(issue);
    else byOwner.set(owner, [issue]);
  }
  const rows: TavernImportRow[] = [];
  for (const [index, path] of preview.sourcePaths.entries()) {
    const candidate = preview.entries[index] ?? null;
    const issues = byOwner.get(path) ?? [];
    byOwner.delete(path);
    if (candidate !== null || issues.length > 0) rows.push({ path, candidate, status: statusOf(issues), issues });
  }
  const fileIssues = byOwner.get('');
  if (fileIssues) rows.push({ path: '', candidate: null, status: statusOf(fileIssues), issues: fileIssues });
  return rows;
}

export function tavernImportRowCounts(rows: readonly TavernImportRow[]): Readonly<Record<TavernImportRowStatus, number>> {
  const counts = { ready: 0, converted: 0, 'not-imported': 0 };
  for (const { status } of rows) counts[status] += 1;
  return counts;
}

/** The name an imported entry gets; empty when the source has none. */
export function tavernImportCandidateName(candidate: ImportCandidate): string {
  switch (candidate.type) {
    case 'worldbook':
      return deriveTavernWorldbookImportDisplayName(candidate.content.worldbook.comment);
    case 'regex':
      return candidate.content.scriptName;
    case 'script':
      return candidate.content.name;
  }
}

/** The primary keywords of a worldbook entry; other kinds have none. */
export function tavernImportCandidateKeys(candidate: ImportCandidate): readonly string[] {
  return candidate.type === 'worldbook' ? candidate.content.worldbook.keys : [];
}
