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

/**
 * The source object an issue belongs to: one worldbook record or one item of a
 * regex batch. Anything else (a single regex or script, top-level fields) is
 * the whole file.
 */
function issueRoot(format: TavernJsonImportPreview['format'], path: string): string {
  const segments = path.split('/').slice(1);
  if (format === 'worldbook' && segments[0] === 'entries' && segments.length >= 2) {
    return `/entries/${segments[1]}`;
  }
  if (format === 'regex-batch' && segments.length >= 1 && /^\d+$/u.test(segments[0]!)) {
    return `/${segments[0]}`;
  }
  return '';
}

function statusOf(issues: readonly ImportIssue[]): TavernImportRowStatus {
  if (issues.some(({ severity }) => severity === 'error')) return 'not-imported';
  return issues.length > 0 ? 'converted' : 'ready';
}

/**
 * One row per source entry with the issues found in it, in file order, then
 * one row per source object whose issues belong to no importable entry. Any
 * error blocks the whole import, so its rows are marked not imported.
 */
export function tavernImportReviewRows(preview: TavernJsonImportPreview): readonly TavernImportRow[] {
  const byRoot = new Map<string, ImportIssue[]>();
  for (const issue of preview.issues) {
    const root = issueRoot(preview.format, issue.path);
    const list = byRoot.get(root);
    if (list) list.push(issue);
    else byRoot.set(root, [issue]);
  }
  const rows: TavernImportRow[] = preview.entries.map((candidate, index) => {
    const path = preview.entryPaths[index] ?? '';
    const issues = byRoot.get(path) ?? [];
    byRoot.delete(path);
    return { path, candidate, status: statusOf(issues), issues };
  });
  // Issues come errors first; these rows follow the file instead, with the whole file last.
  const rest = [...byRoot].sort(([left], [right]) => (
    left === '' ? 1 : right === '' ? -1 : left.localeCompare(right, 'en', { numeric: true })
  ));
  for (const [path, issues] of rest) {
    rows.push({ path, candidate: null, status: statusOf(issues), issues });
  }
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
