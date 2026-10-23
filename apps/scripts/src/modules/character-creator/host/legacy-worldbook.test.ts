// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { convertLegacyOpeningWorldbook } from './legacy-worldbook';

function fixture() {
  const draft = createOpeningDraft();
  Object.assign(draft.protagonist, { name: '青禾', identity: '游方散修',
    techniques: [{ name: '长春诀', description: '运转周天', realm: '入门', proficiency: 10 }],
    fortunes: [{ name: '天缘', description: '缘法深厚' }] });
  draft.companions = [{ name: '明月', backstory: '旧日相识' }];
  return { customRoot: { keep: true }, entries: {
    '0': { uid: 0, comment: '用户条目', content: '保留原文' },
    '7': { uid: 7, comment: '开局设定', disable: true, constant: true, position: 0, order: 100,
      content: `本聊天开局设定（人物事实）：\n${JSON.stringify({ protagonist: draft.protagonist, companions: draft.companions })}`,
      extra: { userNote: '保留', daoyuanOpening: { schemaVersion: 1, data: {
        attemptId: '00000000-0000-4000-8000-000000000001', avatar: 'card.png', chatId: 'old-chat',
        retainedHash: `sha256:${'0'.repeat(64)}`, settingHash: `sha256:${'1'.repeat(64)}`,
      } } },
    },
  } };
}
describe('legacy opening worldbook conversion', () => {
  it('splits facts, preserves user content and entry settings, and is idempotent', () => {
    const source = fixture(); const before = structuredClone(source);
    const { worldbook, converted } = convertLegacyOpeningWorldbook(source);
    expect(converted).toBe(1); expect(source).toEqual(before);
    expect(worldbook.customRoot).toEqual(source.customRoot);
    expect(worldbook.entries['0']).toEqual(source.entries['0']);
    const settings = Object.values(worldbook.entries).filter((entry) => entry.uid !== 0);
    expect(settings.map((entry) => entry.comment)).toEqual(['青禾-功法设定-长春诀', '青禾-气运命格-天缘', '天命道侣-明月', '青禾-人物设定']);
    expect(settings.map((entry) => entry.content).join('\n')).toContain('旧日相识');
    for (const entry of settings) expect(entry).toMatchObject({ disable: true, constant: true, position: 0, order: 100, extra: source.entries['7'].extra });
    expect(new Set(Object.values(worldbook.entries).map((entry) => entry.uid)).size).toBe(Object.keys(worldbook.entries).length);
    expect(convertLegacyOpeningWorldbook(worldbook)).toEqual({ worldbook, converted: 0 });
  });
  it('ignores unowned lookalike JSON and already edited prose', () => {
    const source = fixture(); source.entries['7'].extra.daoyuanOpening.data.settingHash = 'invalid';
    expect(convertLegacyOpeningWorldbook(source)).toEqual({ worldbook: source, converted: 0 });
    const edited = fixture(); edited.entries['7'].content = '用户重新编写的设定';
    expect(convertLegacyOpeningWorldbook(edited)).toEqual({ worldbook: edited, converted: 0 });
  });
  it.each(['{broken', '{"protagonist":{}}'])('rejects invalid historical JSON without changing it', (json) => {
    const source = fixture(); source.entries['7'].content = `本聊天开局设定（人物事实）：\n${json}`;
    const before = structuredClone(source);
    expect(convertLegacyOpeningWorldbook(source)).toEqual({ worldbook: before, converted: 0 }); expect(source).toEqual(before);
  });
  it('refuses to silently discard unknown fields', () => {
    const source = fixture(); source.entries['7'].content = source.entries['7'].content.replace('{"protagonist":', '{"custom":"不能丢失","protagonist":');
    expect(convertLegacyOpeningWorldbook(source)).toEqual({ worldbook: source, converted: 0 });
  });
});
