import type { LocalPreviewInteractionEntryV1 } from '@daoyuan/previewer/view-model';
import { diffTextLines, lineDiffRows, type LineDiff, type LineDiffRow } from '@daoyuan/ui/line-diff/model';

import type { ConfigurationTranslator } from './configuration-text';

export type EntryReplacement = NonNullable<LocalPreviewInteractionEntryV1['replacement']>;

/** The badge a patched entry shows: whether its patches apply, and if not, why. */
export type ReplacementState = Readonly<{
  label: Parameters<ConfigurationTranslator>[0];
  tone: 'ok' | 'danger' | 'warn';
}>;

/**
 * The text-patch outcome as one badge: merged, conflicting edits, an authoring
 * base whose original cannot be confirmed (`text-base-mismatch`) and changes
 * too far apart to align (`text-alignment-limit`). Other failures keep their
 * status words; a target returning to its original has no badge.
 */
export function replacementState(replacement: EntryReplacement): ReplacementState | null {
  switch (replacement.status) {
    case 'merged': return { label: 'replacement.state.merged', tone: 'ok' };
    case 'conflict': return { label: 'replacement.state.conflict', tone: 'danger' };
    case 'invalid-patch':
      if (replacement.failure === 'text-base-mismatch') return { label: 'replacement.state.unverified', tone: 'warn' };
      if (replacement.failure === 'text-alignment-limit') return { label: 'replacement.state.needsUpdate', tone: 'warn' };
      return { label: 'replacement.status.invalid-patch', tone: 'danger' };
    case 'invalid-result': return { label: 'replacement.status.invalid-result', tone: 'danger' };
    case 'original-unavailable': return { label: 'replacement.status.original-unavailable', tone: 'warn' };
    case 'original': return null;
  }
}

/** The patched entry's owner as the note names it, such as "Core" and its next version. */
type ReplacementOwner = Readonly<{ name: string; version: string | null }>;

/**
 * A patched entry's state in one line: where its patches were made and merged,
 * or why they do not apply, then whether saving changes it and how the read
 * content compares with what they expect. Fields are named only for entries
 * without a text body, whose changes open as a line diff instead.
 */
export function replacementNote(
  replacement: EntryReplacement,
  owner: ReplacementOwner,
  textBody: boolean,
  t: ConfigurationTranslator,
): string {
  const { baseVersion, conflictLine, failure } = replacement;
  const current = owner.version;
  const separator = t('replacement.listSeparator');
  const pointers = replacement.pointers.map((pointer) => pointer || '/').join(separator);
  let outcome: string | null = null;
  switch (replacement.status) {
    case 'merged':
      outcome = replacement.rebasedFrom?.length && current
        ? t('replacement.note.rebased', { owner: owner.name, versions: replacement.rebasedFrom.join(separator), current })
        : !textBody && pointers ? t('replacement.fields', { pointers }) : null;
      break;
    case 'original':
      outcome = t('replacement.status.original');
      break;
    case 'conflict':
      outcome = baseVersion && current
        ? t('replacement.upstream', { version: baseVersion, current })
        : conflictLine
          ? t(replacement.providerCount === 2 ? 'replacement.note.conflictLineTwo' : 'replacement.note.conflictLine', { line: conflictLine })
          : pointers ? t('replacement.conflictFields', { pointers }) : null;
      break;
    case 'invalid-patch':
      outcome = baseVersion && failure === 'text-base-mismatch'
        ? t('replacement.note.unverified', { owner: owner.name, version: baseVersion })
        : baseVersion && failure === 'text-alignment-limit'
          ? t('replacement.note.needsUpdate', { owner: owner.name, version: baseVersion })
          : null;
      break;
    case 'invalid-result':
    case 'original-unavailable':
      break;
  }
  return [
    outcome,
    replacement.change === 'added' || replacement.change === 'changed' ? t(`replacement.change.${replacement.change}`) : null,
    replacement.restorePending
      ? t('replacement.restorePending')
      : replacement.observation === null || replacement.observation === 'expected'
        ? null
        : t(`replacement.observation.${replacement.observation}`),
  ].filter(Boolean).join(' · ');
}

/** Where a block sits in the combined body, as its head row says it. */
function blockLocation(block: LineDiff['blocks'][number], t: ConfigurationTranslator): string {
  if (block.removed.length > 0) return t('replacement.blockLine', { line: block.at + 1 });
  return block.at === 0 ? t('replacement.blockStart') : t('replacement.blockAfter', { line: block.at });
}

/**
 * The combined body against the published original as line-diff rows. With a
 * single provider every block is its change, so each run of rows between
 * collapsed gaps opens with a head naming it and where its first block sits.
 * The merge reports no per-line contributors, so several providers' changes
 * show without heads.
 */
export function replacementDiffRows(
  original: string,
  body: string,
  providers: readonly string[],
  t: ConfigurationTranslator,
): Readonly<{ rows: readonly LineDiffRow[]; blocks: LineDiff['blocks'] }> {
  const { lines, blocks } = diffTextLines(original, body);
  const rows = lineDiffRows(lines, 1);
  const [provider] = providers;
  if (providers.length !== 1 || provider === undefined) return { rows, blocks };
  const headed: LineDiffRow[] = [];
  let run: LineDiffRow[] = [];
  const close = () => {
    const first = run.find((row) => row.kind === 'line' && row.line.block !== null);
    const block = first?.kind === 'line' && first.line.block !== null ? blocks[first.line.block] : undefined;
    if (block) headed.push({ kind: 'head', title: provider, detail: blockLocation(block, t) });
    headed.push(...run);
    run = [];
  };
  for (const row of rows) {
    if (row.kind === 'gap') {
      close();
      headed.push(row);
    } else {
      run.push(row);
    }
  }
  close();
  return { rows: headed, blocks };
}
