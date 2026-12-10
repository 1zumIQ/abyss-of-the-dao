import { describe, expect, it } from 'vitest';

import { COMMIT_TYPES, SUMMARY_MAX_LENGTH, commitMessageProblems } from '../commit-message/check.mjs';

describe('commit message check', () => {
  it.each(COMMIT_TYPES)('accepts the type %s', (type) => {
    expect(commitMessageProblems(`${type}(workshop): keep pagination clear of preview dock\n`)).toEqual([]);
  });

  it.each([
    ['a subject without a scope', 'test: assert behaviour through roles\n'],
    ['several scopes', 'refactor(auth,redis): share the quota key\n'],
    ['a breaking change marker', 'feat(registry)!: drop the v1 index reader\n'],
    ['a body after an empty line', 'fix(workshop): keep pagination clear of preview dock\n\nFixes #29\n'],
    ['a summary of exactly the limit', `fix(ui): ${'a'.repeat(SUMMARY_MAX_LENGTH)}\n`],
  ])('accepts %s', (_, message) => {
    expect(commitMessageProblems(message)).toEqual([]);
  });

  it.each([
    ['a merge', "Merge remote-tracking branch 'origin/dev-cf' into task\n"],
    ['a revert Git wrote', 'Revert "fix(workshop): keep pagination clear of preview dock"\n\nThis reverts commit 1234567.\n'],
    ['a fixup for a later rebase', 'fixup! fix(workshop): keep pagination clear of preview dock\n'],
  ])('leaves %s as Git wrote it', (_, message) => {
    expect(commitMessageProblems(message)).toEqual([]);
  });

  it.each([
    ['no type', 'keep pagination clear of preview dock\n'],
    ['an unknown type', 'update(workshop): keep pagination clear of preview dock\n'],
    ['an upper-case scope', 'fix(Workshop): keep pagination clear of preview dock\n'],
    ['a summary over the limit', `fix(ui): ${'a'.repeat(SUMMARY_MAX_LENGTH + 1)}\n`],
    ['a summary that ends in a full stop', 'fix(ui): keep the dock visible.\n'],
    ['a capitalized summary', 'fix(ui): Keep the dock visible\n'],
    ['a summary that is not English', 'fix(ui): 修复分页\n'],
    ['a body on the second line', 'fix(ui): keep the dock visible\nFixes #29\n'],
    ['an empty message', '\n# Please enter the commit message for your changes.\n'],
  ])('rejects %s', (_, message) => {
    expect(commitMessageProblems(message)).not.toEqual([]);
  });

  it('reads only what Git commits: no comment lines and nothing below the scissors line', () => {
    const message = [
      'fix(ui): keep the dock visible',
      '# On branch task',
      '# ------------------------ >8 ------------------------',
      'diff --git a/file b/file',
      'This Line Would Otherwise Be A Second Line',
    ].join('\n');

    expect(commitMessageProblems(message)).toEqual([]);
  });
});
