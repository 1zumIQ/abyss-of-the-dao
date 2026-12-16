import { describe, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { createInMemoryScriptReviewReplacementOriginals } from '@daoyuan/script-review/testing/replacement-originals';

import type { ScriptReviewReplacementOriginalReader } from './persistence';
import {
  readScriptReviewReplacementBodies,
  scriptReviewReplacementEntryIds,
  type ScriptReviewReplacementContent,
} from './replacement-sources';

const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac32102';
const ownerId = 'mod:pub_v1_0123456789abcdef0123456789abcdef.helpers';
const target = { packageId: ownerId, entryId: 'entry_019ac375-2a81-7c02-9019-7ed13a459252' };
const replacementId = 'entry_019ac375-2a81-7c02-9019-7ed13a459251';
const addedId = 'entry_019ac375-2a81-7c02-9019-7ed13a459250';

const original = {
  name: 'Round counter',
  enabled: true,
  content: 'render();',
  info: '',
  button: { enabled: true, buttons: [] },
  data: {},
  export_with: { data: true, button: true },
};

function content(
  patch: readonly unknown[],
  dependencies: Readonly<Record<string, string>> = { [ownerId]: '^1.0.0' },
): ScriptReviewReplacementContent {
  const entries: Readonly<Record<string, Readonly<{ type: string; operation: string }>>> = {
    [addedId]: { type: 'script', operation: 'add', content: original } as Readonly<{ type: string; operation: string }>,
    [replacementId]: { type: 'script', operation: 'replace', target, patch } as Readonly<{ type: string; operation: string }>,
    other: { type: 'worldbook', operation: 'replace', target, patch } as Readonly<{ type: string; operation: string }>,
  };
  return { contentVersion: 4, dependencies, entries };
}

const originals = () => createInMemoryScriptReviewReplacementOriginals([
  { target, kind: 'script', ownerVersion: '1.2.0', content: original },
]);

function read(entries: ScriptReviewReplacementContent, reader: ScriptReviewReplacementOriginalReader = originals()) {
  return runPromise(readScriptReviewReplacementBodies(submissionId, entries, reader));
}

describe('Script Review replacement sources', () => {
  it('lists only script replacements', () => {
    expect(scriptReviewReplacementEntryIds(content([]))).toEqual([replacementId]);
  });

  it('reviews a script replacement as its patched target, never as the bare patch', async () => {
    const reader = originals();
    const result = await read(content([{ op: 'replace', path: '/content', value: 'fetch(secret);' }]), reader);
    expect(result).toEqual({
      ok: true,
      value: { [replacementId]: { ...original, content: 'fetch(secret);' } },
    });
    expect(reader.requests).toEqual([{ submissionId, target }]);
  });

  it.each([
    ['a mismatched target kind', createInMemoryScriptReviewReplacementOriginals([
      { target, kind: 'regex', ownerVersion: '1.2.0', content: original },
    ])],
    ['an unknown target', createInMemoryScriptReviewReplacementOriginals([])],
    ['a failing reader', vi.fn<ScriptReviewReplacementOriginalReader>(async () => { throw new Error('storage unavailable'); })],
    ['an original that is not a script', createInMemoryScriptReviewReplacementOriginals([
      { target, kind: 'script', ownerVersion: '1.2.0', content: { displayName: 'Not a script' } },
    ])],
  ])('fails closed when the original is unavailable: %s', async (_case, reader) => {
    await expect(read(content([]), reader)).resolves.toMatchObject({ ok: false, code: 'replacement_original_unavailable' });
  });

  it('reads a shared target once and evaluates both scripts independently', async () => {
    const reader = originals();
    const first = content([{ op: 'replace', path: '/content', value: 'first();' }]);
    const second = content([{ op: 'replace', path: '/info', value: 'second' }]);
    const result = await read({
      ...first, entries: { ...first.entries, [addedId]: second.entries[replacementId]! },
    }, reader);
    expect(result).toMatchObject({ ok: true, value: {
      [replacementId]: { content: 'first();', info: '' },
      [addedId]: { content: original.content, info: 'second' },
    } });
    expect(reader.requests).toEqual([{ submissionId, target }]);
  });

  it('fails closed without a reader', async () => {
    await expect(runPromise(readScriptReviewReplacementBodies(submissionId, content([]), undefined)))
      .resolves.toMatchObject({ ok: false, code: 'replacement_original_unavailable' });
  });

  it.each([
    ['a failed test', [{ op: 'test', path: '/content', value: 'other();' }]],
    ['a missing location', [{ op: 'replace', path: '/missing/field', value: 1 }]],
    ['an identity change', [{ op: 'replace', path: '/name', value: 'Renamed' }]],
    ['an invalid result', [{ op: 'replace', path: '/content', value: 42 }]],
  ])('fails closed when the patch does not apply: %s', async (_case, patch) => {
    await expect(read(content(patch))).resolves.toMatchObject({ ok: false, code: 'replacement_patch_invalid' });
  });

  it('reads no original for content without script replacements', async () => {
    const reader = originals();
    const entries = { ...content([]), entries: { [addedId]: content([]).entries[addedId]! } };
    await expect(read(entries, reader)).resolves.toEqual({ ok: true, value: {} });
    expect(reader.requests).toEqual([]);
  });

});
