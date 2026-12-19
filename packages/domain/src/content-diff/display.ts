/**
 * How every bounded-diff view reads a change: the text of a value, the range of
 * a relation, the name of an asset and the change totals per section. Review
 * and the editor's release page group changes differently, but read them here.
 */

/** What a view shows where a side of a change has no value. */
const REVIEW_DIFF_ABSENT_TEXT = '∅';

type DiffScalar = string | number | boolean | null;

/** A scalar on one line: a string keeps its escapes visible, without the quotes. */
export function reviewDiffScalarText(value: DiffScalar): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value).slice(1, -1);
  return String(value);
}

/** The ranges before and after a relation change; a side without a range reads as absent. */
export function reviewDiffRelationRanges(
  change: Readonly<{ beforeRange: string | null; afterRange: string | null }>,
): Readonly<{ before: string; after: string }> {
  return {
    before: change.beforeRange ?? REVIEW_DIFF_ABSENT_TEXT,
    after: change.afterRange ?? REVIEW_DIFF_ABSENT_TEXT,
  };
}

type DiffAsset = Readonly<{ label: string; path: string }>;

/** The asset a change is about: the removed one, otherwise the one in this version. */
export function reviewDiffAssetSubject<Asset extends DiffAsset>(
  change: Readonly<{ kind: 'added'; after: Asset } | { kind: 'removed'; before: Asset } | { kind: 'changed'; after: Asset }>,
): Asset {
  return change.kind === 'removed' ? change.before : change.after;
}

/** An asset's name, or its path when it has none. */
export function reviewDiffAssetLabel(asset: DiffAsset): string {
  return asset.label || asset.path;
}

export type ReviewDiffChangeTotals = Readonly<{
  packageFields: number;
  relations: number;
  entries: number;
  assets: number;
  styles: number;
  readme: number;
  /** README and styles together. */
  textFiles: number;
}>;

/** Every change per section, including the ones the bounded diff does not carry. */
export function reviewDiffChangeTotals(
  diff: Readonly<{
    summary: Readonly<{
      packageFieldChanges: number;
      relationChanges: number;
      entryChanges: number;
      assetChanges: number;
      textFileChanges: number;
    }>;
    sections: Readonly<{ styleChanges: Readonly<{ totalCount: number }> }>;
    readmeChange: unknown;
  }>,
): ReviewDiffChangeTotals {
  return {
    packageFields: diff.summary.packageFieldChanges,
    relations: diff.summary.relationChanges,
    entries: diff.summary.entryChanges,
    assets: diff.summary.assetChanges,
    styles: diff.sections.styleChanges.totalCount,
    readme: diff.readmeChange === null ? 0 : 1,
    textFiles: diff.summary.textFileChanges,
  };
}
