import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';

import { replacementDiffRows, replacementNote, replacementState, type EntryReplacement } from './replacement-presentation';

const t = (key: keyof typeof configurationWorkbenchMessages.en, parameters?: MessageParameters) => (
  translate(configurationWorkbenchMessages, 'en', key, parameters)
);

function replacement(fields: Partial<EntryReplacement> = {}): EntryReplacement {
  return {
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.lore' },
    status: 'merged',
    change: 'preserved',
    providerCount: 1,
    providers: [{ label: { kind: 'named', name: '青云宗扩展' }, version: '0.9.4' }],
    pointers: ['/worldbook/content'],
    conflicting: false,
    observation: null,
    restorePending: false,
    canRestore: false,
    ...fields,
  };
}

const core = { name: 'Core', version: '5.5.0' };

describe('replacementState', () => {
  it('maps the text-patch outcomes onto the four badges', () => {
    expect(replacementState(replacement())).toEqual({ label: 'replacement.state.merged', tone: 'ok' });
    expect(replacementState(replacement({ status: 'conflict', conflicting: true })))
      .toEqual({ label: 'replacement.state.conflict', tone: 'danger' });
    expect(replacementState(replacement({ status: 'invalid-patch', failure: 'text-base-mismatch', baseVersion: '5.3.0' })))
      .toEqual({ label: 'replacement.state.unverified', tone: 'warn' });
    expect(replacementState(replacement({ status: 'invalid-patch', failure: 'text-alignment-limit', baseVersion: '5.1.0' })))
      .toEqual({ label: 'replacement.state.needsUpdate', tone: 'warn' });
  });

  it('keeps the status words of other failures and shows no badge for a returned original', () => {
    expect(replacementState(replacement({ status: 'invalid-patch', failure: 'operation-failed' })))
      .toEqual({ label: 'replacement.status.invalid-patch', tone: 'danger' });
    expect(replacementState(replacement({ status: 'invalid-result' })))
      .toEqual({ label: 'replacement.status.invalid-result', tone: 'danger' });
    expect(replacementState(replacement({ status: 'original-unavailable' })))
      .toEqual({ label: 'replacement.status.original-unavailable', tone: 'warn' });
    expect(replacementState(replacement({ status: 'original', change: 'removed' }))).toBeNull();
  });
});

describe('replacementNote', () => {
  it('says where a merged text patch was made and that saving adds it', () => {
    expect(replacementNote(replacement({ rebasedFrom: ['5.4.0'], change: 'added' }), core, true, t))
      .toBe('Made against Core 5.4.0 and merged into 5.5.0 · New on save');
  });

  it('names a conflicting line, an unconfirmed base and a base too far behind', () => {
    expect(replacementNote(replacement({ status: 'conflict', conflicting: true, conflictLine: 12, providerCount: 2 }), core, true, t))
      .toBe(t('replacement.note.conflictLineTwo', { line: 12 }));
    expect(replacementNote(replacement({ status: 'invalid-patch', failure: 'text-base-mismatch', baseVersion: '5.3.0' }), core, true, t))
      .toBe('Made against Core 5.3.0, whose original body cannot be confirmed, so the change is not applied.');
    expect(replacementNote(replacement({ status: 'invalid-patch', failure: 'text-alignment-limit', baseVersion: '5.1.0' }), core, true, t))
      .toBe('Too much changed since Core 5.1.0 to merge automatically, so the change is not applied until its author updates it.');
  });

  it('names changed fields only for entries without a text body', () => {
    const fields = replacement({ pointers: ['/findRegex', '/replaceString'] });
    expect(replacementNote(fields, core, false, t)).toBe(t('replacement.fields', { pointers: '/findRegex, /replaceString' }));
    expect(replacementNote(fields, core, true, t)).toBe('');
  });
});

describe('replacementDiffRows', () => {
  const original = ['a', 'b', 'c', 'd', 'e', 'f'].join('\n');

  it('heads each run of a single provider’s changes with where its first block sits', () => {
    const body = ['a', 'B', 'c', 'd', 'e', 'f', 'g'].join('\n');
    const { rows } = replacementDiffRows(original, body, ['青云宗扩展 v0.9.4'], t);
    expect(rows.map((row) => (row.kind === 'line' ? `${row.line.kind}:${row.line.parts.map(({ text }) => text).join('')}` : row.kind === 'gap'
      ? `gap:${row.count}` : `head:${row.title}:${row.detail}`))).toEqual([
      'head:青云宗扩展 v0.9.4:line 2',
      'same:a',
      'del:b',
      'ins:B',
      'same:c',
      'gap:2',
      'head:青云宗扩展 v0.9.4:after line 6',
      'same:f',
      'ins:g',
    ]);
  });

  it('draws several providers’ changes without heads, as the merge does not attribute lines', () => {
    const body = ['A', 'b', 'c', 'd', 'e', 'f'].join('\n');
    const { rows } = replacementDiffRows(original, body, ['青云宗扩展 v0.9.4', '寒山雪境 v2.1.0'], t);
    expect(rows.some((row) => row.kind === 'head')).toBe(false);
    expect(replacementDiffRows(original, body, ['青云宗扩展 v0.9.4'], t).rows[0])
      .toEqual({ kind: 'head', title: '青云宗扩展 v0.9.4', detail: 'line 1' });
  });
});
