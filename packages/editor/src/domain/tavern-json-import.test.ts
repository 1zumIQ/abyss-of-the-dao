import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@daoyuan/domain/mod-content';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

import { deriveTavernWorldbookImportDisplayName } from '@daoyuan/editor/domain/kinds';
import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_ISSUE_SAMPLES_PER_SEVERITY,
} from './tavern-json-import';

describe('parseTavernJsonImport', () => {
  it('projects a current SillyTavern worldbook export and reports visible normalization', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        7: {
          uid: 7,
          displayIndex: 12,
          comment: '北境\r\n传说',
          content: 'Cafe\u0301',
          key: ['雪'],
          keysecondary: ['霜'],
          constant: false,
          vectorized: false,
          selective: true,
          selectiveLogic: 3,
          addMemo: true,
          order: 90,
          position: 4,
          disable: true,
          probability: 80,
          useProbability: true,
          depth: 6,
          role: 2,
          scanDepth: null,
          useGroupScoring: null,
          characterFilter: {
            isExclude: false,
            names: ['Xiaoguang'],
            tags: [],
          },
          extra: { provider: 'third-party' },
        },
      },
      originalData: { source: 'character_book' },
    }), {
      mode: 'append',
      existingEntries: [],
    });

    expect(preview.format).toBe('worldbook');
    expect(preview.counts).toEqual({ total: 1, worldbook: 1, regex: 0, script: 0 });
    expect(preview.canImport).toBe(true);
    expect(preview.entries).toEqual([
      expect.objectContaining({
        type: 'worldbook',
        sourceId: 7,
        content: {
          worldbook: expect.objectContaining({
            comment: '北境\n传说',
            content: 'Café',
            keys: ['雪'],
            secondary_keys: ['霜'],
            insertion_order: 90,
            enabled: false,
            position: 'after_char',
            use_regex: true,
            extensions: expect.objectContaining({
              display_index: 12,
              position: 4,
              probability: 80,
              selectiveLogic: 3,
              depth: 6,
              role: 2,
              use_group_scoring: false,
            }),
          }),
        },
      }),
    ]);
    expect(preview.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', path: '/entries/7/comment' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/7/content' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/7/useGroupScoring' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/7/characterFilter' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/7/extra' }),
      expect.objectContaining({ severity: 'warning', path: '/originalData' }),
    ]));
    expect(preview.issues).not.toContainEqual(expect.objectContaining({
      path: '/entries/7/addMemo',
    }));
  });

  it('preserves a Tavern memo while reporting the trimmed Workshop display name', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        51: {
          uid: 51,
          comment: '人物详情: 楚瑶 ',
          content: '人物设定',
        },
      },
    }), {
      mode: 'append',
      existingEntries: [],
    });

    expect(preview.canImport).toBe(true);
    expect(preview.entries).toEqual([
      expect.objectContaining({
        type: 'worldbook',
        content: {
          worldbook: expect.objectContaining({
            comment: '人物详情: 楚瑶 ',
          }),
        },
      }),
    ]);
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'warning',
      code: 'compatibility-conversion',
      path: '/entries/51/comment',
    }));
  });

  it('imports long extension-managed memos verbatim and derives a bounded display name', () => {
    const memo = (title: string, length: number) => {
      const prefix = `${title}<!--ACU_SKILL_META_START{"note":"`;
      const suffix = '"}ACU_SKILL_META_END-->';
      return `${prefix}${'注'.repeat(length - prefix.length - suffix.length)}${suffix}`;
    };
    const comments = [
      memo('人物详情：辟易川', 1_945),
      memo('半步超脱', 1_746),
      memo('边界', WORKSHOP_CONTENT_NAME_MAX_LENGTH),
    ];
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: Object.fromEntries(comments.map((comment, uid) => [uid, {
        uid, comment, content: '人物设定',
      }])),
    }), { mode: 'append', existingEntries: [] });

    expect(preview.canImport).toBe(true);
    expect(preview.entries.map((entry) => (
      entry.type === 'worldbook' ? entry.content.worldbook.comment : null
    ))).toEqual(comments);
    expect(preview.issues).toEqual(expect.arrayContaining(comments.map((_, uid) => (
      expect.objectContaining({
        severity: 'warning',
        code: 'compatibility-conversion',
        path: `/entries/${uid}/comment`,
      })
    ))));
    for (const comment of comments) {
      const displayName = deriveTavernWorldbookImportDisplayName(comment);
      expect(comment.startsWith(displayName)).toBe(true);
      expect(displayName.length).toBeLessThanOrEqual(IMAGE_NAME_MAX_LENGTH);
      expect(workshopDymodEntityDisplayNameSchemaV1.parse(displayName)).toBe(displayName);
    }
    expect(deriveTavernWorldbookImportDisplayName(`${'名'.repeat(IMAGE_NAME_MAX_LENGTH - 1)}😀尾`))
      .toBe('名'.repeat(IMAGE_NAME_MAX_LENGTH - 1));
  });

  it('rejects an imported memo above the entry text capacity', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: { 1: { uid: 1, comment: '注'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH + 1), content: '内容' } },
    }), { mode: 'append', existingEntries: [] });

    expect(preview.canImport).toBe(false);
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'field-invalid',
      path: '/entries/1/content/worldbook/comment',
    }));
  });

  it('projects native single and bulk Regex exports with SillyTavern legacy placement semantics', () => {
    const single = parseTavernJsonImport(JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174000',
      scriptName: '清理空行',
      findRegex: '/\\n{3,}/g',
      replaceString: '\n\n',
      trimStrings: ['unused'],
      placement: [0],
      disabled: false,
      markdownOnly: false,
      promptOnly: false,
      runOnEdit: true,
      substituteRegex: 0,
      minDepth: -1,
      maxDepth: null,
    }), {
      mode: 'append',
      existingEntries: [],
    });

    expect(single.format).toBe('regex-single');
    expect(single.canImport).toBe(true);
    expect(single.entries).toEqual([
      {
        type: 'regex',
        sourceId: '123e4567-e89b-42d3-a456-426614174000',
        content: {
          scriptName: '清理空行',
          findRegex: '/\\n{3,}/g',
          replaceString: '\n\n',
          trimStrings: ['unused'],
          placement: [1, 2, 3, 5, 6],
          disabled: false,
          markdownOnly: true,
          promptOnly: true,
          runOnEdit: true,
          substituteRegex: 0,
          minDepth: -1,
          maxDepth: null,
        },
      },
    ]);
    expect(single.issues).toContainEqual(expect.objectContaining({
      severity: 'warning',
      path: '/placement',
    }));

    const bulk = parseTavernJsonImport(JSON.stringify([
      {
        id: '123e4567-e89b-42d3-a456-426614174000',
        scriptName: 'A',
        findRegex: 'a',
        placement: [4],
      },
      {
        id: '123e4567-e89b-42d3-a456-426614174000',
        scriptName: 'B',
        findRegex: 'b',
        placement: [2],
      },
    ]), {
      mode: 'append',
      existingEntries: [{
        type: 'regex',
        localId: '123e4567-e89b-42d3-a456-426614174000',
      }],
    });

    expect(bulk.format).toBe('regex-batch');
    expect(bulk.counts).toEqual({ total: 2, worldbook: 0, regex: 2, script: 0 });
    expect(bulk.entries[0]).toEqual(expect.objectContaining({
      content: expect.objectContaining({ placement: [3] }),
    }));
    expect(bulk.issues.filter((issue) => issue.code === 'identity-conflict')).toHaveLength(3);
  });

  it('keeps draft-repairable values importable while locating publish constraints', () => {
    const worldbook = parseTavernJsonImport(JSON.stringify({
      entries: {
        2: {
          uid: 2,
          comment: '',
          content: 'Draft lore',
          position: 8,
          probability: 101,
          groupWeight: 0,
        },
      },
    }), { mode: 'append', existingEntries: [] });
    expect(worldbook.canImport).toBe(true);
    expect(worldbook.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', path: '/entries/2/comment' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/2/position' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/2/probability' }),
      expect.objectContaining({ severity: 'warning', path: '/entries/2/groupWeight' }),
    ]));

    const regex = parseTavernJsonImport(JSON.stringify({
      scriptName: ' Needs trim ',
      findRegex: 'x',
      placement: [2],
      minDepth: -2,
      maxDepth: 10_000,
    }), { mode: 'append', existingEntries: [] });
    expect(regex.canImport).toBe(true);
    expect(regex.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', path: '/scriptName' }),
      expect.objectContaining({ severity: 'warning', path: '/minDepth' }),
      expect.objectContaining({ severity: 'warning', path: '/maxDepth' }),
    ]));
  });

  it('accepts supported hidden behavior and blocks target bounds', () => {
    const grouped = parseTavernJsonImport(JSON.stringify({
      entries: {
        7: {
          uid: 7,
          comment: '分组条目',
          content: '内容',
          group: 'weighted-group',
          groupOverride: true,
          groupWeight: 250,
          useGroupScoring: true,
          matchWholeWords: true,
          matchScenario: true,
        },
      },
    }), { mode: 'append', existingEntries: [] });
    expect(grouped.canImport).toBe(true);
    expect(grouped.entries[0]).toMatchObject({
      content: {
        worldbook: {
          extensions: {
            group: 'weighted-group',
            group_override: true,
            group_weight: 250,
            use_group_scoring: true,
            match_whole_words: true,
            match_scenario: true,
          },
        },
      },
    });
    expect(grouped.issues).not.toContainEqual(expect.objectContaining({
      code: 'installation-incompatible',
    }));

    const incompatible = parseTavernJsonImport(JSON.stringify({
      entries: {
        8: {
          uid: 8,
          comment: '不兼容条目',
          content: '内容',
          key: Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
        },
      },
    }), { mode: 'append', existingEntries: [] });
    expect(incompatible.canImport).toBe(false);
    expect(incompatible.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'installation-incompatible',
      path: '/entries/8/key',
    }));

    const incompatibleStrategy = parseTavernJsonImport(JSON.stringify({
      entries: {
        9: {
          uid: 9,
          comment: '组合不兼容条目',
          content: '内容',
          key: ['primary'],
          keysecondary: ['required filter'],
          selective: true,
          vectorized: true,
        },
      },
    }), { mode: 'append', existingEntries: [] });
    expect(incompatibleStrategy.canImport).toBe(false);
    expect(incompatibleStrategy.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'installation-incompatible',
      path: '/entries/9/vectorized',
    }));

    const incompatibleRegex = parseTavernJsonImport(JSON.stringify({
      id: '123e4567-e89b-42d3-a456-426614174000',
      scriptName: '替换模式',
      findRegex: 'x',
      placement: [2],
      substituteRegex: 2,
      trimStrings: Array.from(
        { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 },
        (_, index) => `trim-${index}`,
      ),
    }), { mode: 'append', existingEntries: [] });
    expect(incompatibleRegex.canImport).toBe(false);
    expect(incompatibleRegex.entries).toEqual([]);
    expect(incompatibleRegex.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'installation-incompatible',
      path: '/trimStrings',
    }));
  });

  it('keeps publication failures as source-located warnings before installability checks', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        12: {
          uid: 12,
          comment: '角色详情：雪',
          content: '内容',
          probability: 101,
          key: Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
        },
      },
    }), { mode: 'append', existingEntries: [] });

    expect(preview.canImport).toBe(true);
    expect(preview.entries).toHaveLength(1);
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'warning',
      code: 'field-invalid',
      path: '/entries/12/probability',
    }));
    expect(preview.issues).not.toContainEqual(expect.objectContaining({
      code: 'installation-incompatible',
    }));
    expect(preview.issues).not.toContainEqual(expect.objectContaining({
      path: '/entries/12/comment',
    }));
  });

  it('blocks malformed JSON, unsupported roots, and field type errors without candidates', () => {
    const malformed = parseTavernJsonImport('{\n  "entries": {', {
      mode: 'append',
      existingEntries: [],
    });
    expect(malformed.canImport).toBe(false);
    expect(malformed.entries).toEqual([]);
    expect(malformed.issues[0]).toEqual(expect.objectContaining({
      severity: 'error',
      code: 'json-syntax',
    }));
    expect(malformed.issues[0]?.message).toContain('line 2');

    const unsupported = parseTavernJsonImport('{"hello":"world"}', {
      mode: 'append',
      existingEntries: [],
    });
    expect(unsupported.canImport).toBe(false);
    expect(unsupported.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'unsupported-root',
      path: '',
    }));

    const wrongType = parseTavernJsonImport(JSON.stringify({
      entries: {
        0: { uid: 0, comment: 42 },
      },
    }), {
      mode: 'replace',
      existingEntries: [],
    });
    expect(wrongType.canImport).toBe(false);
    expect(wrongType.entries).toEqual([]);
    expect(wrongType.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'field-invalid',
      path: '/entries/0/comment',
    }));

    const duplicateKey = parseTavernJsonImport(
      '{"scriptName":"First","scriptName":"Second","findRegex":"x","placement":[2]}',
      { mode: 'append', existingEntries: [] },
    );
    expect(duplicateKey.canImport).toBe(false);
    expect(duplicateKey.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'duplicate-key',
      path: '/scriptName',
    }));

    const tooDeep = parseTavernJsonImport(
      `${'['.repeat(33)}${']'.repeat(33)}`,
      { mode: 'append', existingEntries: [] },
    );
    expect(tooDeep.canImport).toBe(false);
    expect(tooDeep.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'resource-limit',
    }));
  });

  it('rejects source text beyond the bounded import budget', () => {
    const preview = parseTavernJsonImport(
      ' '.repeat(WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes + 1),
      { mode: 'append', existingEntries: [] },
    );
    expect(preview.canImport).toBe(false);
    expect(preview.entries).toEqual([]);
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'source-too-large',
    }));
  });

  it('bounds diagnostic samples and oversized paths without hiding omitted warnings', () => {
    const unknownFields = Object.fromEntries(Array.from(
      { length: WORKSHOP_TAVERN_JSON_IMPORT_MAX_ISSUE_SAMPLES_PER_SEVERITY + 25 },
      (_, index) => [`unknown${index}`, true],
    ));
    const preview = parseTavernJsonImport(JSON.stringify({
      scriptName: 'Bounded diagnostics',
      findRegex: 'snow',
      placement: [2],
      ['x'.repeat(1_024)]: true,
      ...unknownFields,
    }), { mode: 'append', existingEntries: [] });

    expect(preview.canImport).toBe(true);
    expect(preview.issues).toHaveLength(
      WORKSHOP_TAVERN_JSON_IMPORT_MAX_ISSUE_SAMPLES_PER_SEVERITY + 1,
    );
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'warning',
      path: '/<oversized-key>',
    }));
    expect(preview.issues).toContainEqual(expect.objectContaining({
      severity: 'warning',
      code: 'resource-limit',
    }));
    expect(preview.issues.every(({ path }) => path.length <= 300)).toBe(true);
  });
});

describe('parseTavernJsonImport Tavern Helper scripts', () => {
  const scriptOptions = { mode: 'append', existingEntries: [], scriptEditingEnabled: true } as const;
  const nativeScript = {
    type: 'script',
    enabled: true,
    name: 'Round counter',
    id: '5d0c2f8e-3c34-4b8e-9d55-6c9b3b7c1a10',
    content: 'const rounds = 0;\r\nexport { rounds };',
    info: 'Counts rounds.',
    button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
    data: { rounds: 0, nested: { list: [1, 'two'] } },
    export_with: { data: true, button: false },
  };

  it('imports one native script, drops its host ID and reports every normalization', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      ...nativeScript,
      folderId: 'host-folder',
      button: { ...nativeScript.button, hidden: true, buttons: [{ name: 'Reset', visible: true, color: 'red' }] },
      export_with: { ...nativeScript.export_with, extra: true },
    }), scriptOptions);

    expect(preview).toMatchObject({
      format: 'script-single',
      canImport: true,
      counts: { total: 1, worldbook: 0, regex: 0, script: 1 },
    });
    expect(preview.entries).toEqual([{
      type: 'script',
      content: {
        name: 'Round counter',
        enabled: true,
        content: 'const rounds = 0;\nexport { rounds };',
        info: 'Counts rounds.',
        button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
        data: { rounds: 0, nested: { list: [1, 'two'] } },
        export_with: { data: true, button: false },
      },
    }]);
    expect(JSON.stringify(preview.entries)).not.toContain(nativeScript.id);
    expect(preview.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', code: 'text-normalized', path: '/content' }),
      expect.objectContaining({ severity: 'warning', code: 'unsupported-field', path: '/folderId' }),
      expect.objectContaining({ severity: 'warning', code: 'unsupported-field', path: '/button/hidden' }),
      expect.objectContaining({ severity: 'warning', code: 'unsupported-field', path: '/button/buttons/0/color' }),
      expect.objectContaining({ severity: 'warning', code: 'unsupported-field', path: '/export_with/extra' }),
    ]));
    expect(preview.issues.some(({ path }) => path === '/id')).toBe(false);
  });

  it('imports LF code without a normalization warning', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      ...nativeScript,
      content: 'export const rounds = 0;',
    }), scriptOptions);
    expect(preview.canImport).toBe(true);
    expect(preview.issues).toEqual([]);
  });

  it('rejects folders, invalid fields and code that is not NFC', () => {
    const folder = parseTavernJsonImport(JSON.stringify({
      type: 'folder', name: 'Tools', scripts: [nativeScript],
    }), scriptOptions);
    expect(folder.canImport).toBe(false);
    expect(folder.entries).toEqual([]);
    expect(folder.issues).toEqual([expect.objectContaining({
      severity: 'error', code: 'unsupported-root', path: '/type',
    })]);

    const invalid = parseTavernJsonImport(JSON.stringify({
      ...nativeScript,
      button: { enabled: true, buttons: [{ name: 'Reset', visible: 'yes' }] },
    }), scriptOptions);
    expect(invalid.canImport).toBe(false);
    expect(invalid.issues).toEqual([expect.objectContaining({
      severity: 'error', code: 'field-invalid', path: '/button/buttons/0/visible',
    })]);

    const invalidData = parseTavernJsonImport(
      JSON.stringify({ ...nativeScript, data: [1, 2] }),
      scriptOptions,
    );
    expect(invalidData.issues).toEqual([expect.objectContaining({ code: 'field-invalid', path: '/data' })]);

    const decomposed = parseTavernJsonImport(JSON.stringify({
      ...nativeScript,
      content: 'const label = "Cafe\u0301";',
    }), scriptOptions);
    expect(decomposed.canImport).toBe(false);
    expect(decomposed.entries).toEqual([]);
    expect(decomposed.issues).toContainEqual(expect.objectContaining({
      severity: 'error', code: 'field-invalid', path: '/content',
    }));
  });

  it('keeps script syntax and module findings as import warnings', () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      ...nativeScript,
      content: 'import lodash from "lodash";\nconst broken = ;',
    }), scriptOptions);
    expect(preview.canImport).toBe(true);
    expect(preview.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', path: '/content' }),
    ]));
    expect(preview.issues.every(({ severity }) => severity === 'warning')).toBe(true);
  });

  it('treats script JSON as unsupported while script editing is unavailable', () => {
    for (const options of [
      { mode: 'append', existingEntries: [] } as const,
      { ...scriptOptions, scriptEditingEnabled: false },
    ]) {
      const preview = parseTavernJsonImport(JSON.stringify(nativeScript), options);
      expect(preview.canImport).toBe(false);
      expect(preview.entries).toEqual([]);
      expect(preview.issues).toEqual([expect.objectContaining({
        severity: 'error', code: 'unsupported-root', path: '',
      })]);
    }
  });
});
