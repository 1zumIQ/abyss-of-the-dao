import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { workshopReplacementContentSha256 } from './replacement-content';

const expected = {
  target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.玄天界低阶随机npc注入' },
  kind: 'regex',
  content: { findRegex: '/\\[RANDOM_NPC\\]/g', replaceString: '<%= x %>', trimStrings: [] },
} as const;

describe('replacement expected-content hash', () => {
  it('hashes the canonical domain-separated expected content', async () => {
    // Preview and the Tavern host ship separately and must agree on these bytes.
    const canonical = '{"content":{"findRegex":"/\\\\[RANDOM_NPC\\\\]/g","replaceString":"<%= x %>","trimStrings":[]},'
      + '"domain":"daoyuan.workshop.tavern.replacement-content.v1","kind":"regex",'
      + '"target":{"entryId":"daoyuan.regex.玄天界低阶随机npc注入","packageId":"daoyuan.core"}}';

    await expect(workshopReplacementContentSha256(expected))
      .resolves.toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'));
  });

  it('is independent of member order', async () => {
    const reordered = {
      content: { trimStrings: [], replaceString: '<%= x %>', findRegex: '/\\[RANDOM_NPC\\]/g' },
      kind: 'regex',
      target: { entryId: expected.target.entryId, packageId: expected.target.packageId },
    };
    await expect(workshopReplacementContentSha256(reordered))
      .resolves.toBe(await workshopReplacementContentSha256(expected));
  });

  it.each([
    ['target owner', { ...expected, target: { ...expected.target, packageId: 'dlc:daoyuan.other' } }],
    ['target entry', { ...expected, target: { ...expected.target, entryId: 'daoyuan.regex.other' } }],
    ['kind', { ...expected, kind: 'worldbook' }],
    ['content', { ...expected, content: { ...expected.content, replaceString: '<%= y %>' } }],
  ])('changes with the %s', async (_name, changed) => {
    await expect(workshopReplacementContentSha256(changed))
      .resolves.not.toBe(await workshopReplacementContentSha256(expected));
  });
});
