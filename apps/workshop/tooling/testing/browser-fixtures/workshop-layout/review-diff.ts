import { unstable_serialize } from 'swr';

import type {
  ReviewDiffChangeQueryV1,
  ReviewDiffChangeTransport,
  ReviewSubmissionDetailTransport,
  ReviewSubmissionDiffTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import { reviewDataKeys } from '@daoyuan/review/ui/data/keys';

/**
 * A large update to one MOD: 58 people converted from Worldbook to Character,
 * a rewritten entry, an added script and a removed entry, with a portrait for
 * each person, a README and a style.
 */
const people = Array.from({ length: 58 }, (_, index) => {
  const surname = ['林', '苏', '沈', '陆', '顾', '叶', '白', '柳'][index % 8]!;
  const given = ['婉儿', '清寒', '知微', '听澜', '砚秋', '若水', '长歌', '明烛'][(index + Math.floor(index / 8)) % 8]!;
  const serial = String(index + 16).padStart(12, '0');
  return {
    name: surname + given,
    entryId: `entry_01a2b7c4-9e10-7a31-8c02-${serial}`,
    assetId: `asset_01a2b7c4-9e10-7a31-8c03-${serial}`,
  };
});
const swordTomb = 'entry_01a2b7c4-9e10-7a31-8c02-5d0000000002';
const signIn = 'entry_019a7f3c-2a10-7c10-8a00-000000000206';
const oldRules = 'entry_01a2b7c4-9e10-7a31-8c02-5d0000000003';
const stylePath = 'assets/a-very-long-stylesheet-name-for-the-character-card-theme.css';

const converted = {
  kind: 'changed' as const, beforeType: 'worldbook' as const, afterType: 'character' as const, moved: false,
};
const entryChanges: ReviewSubmissionDiffTransport['entryChanges'] = [
  ...people.map(({ entryId }, index) => ({
    ...converted, entryId, beforeIndex: index, afterIndex: index, fieldChangeCount: 5, fieldChanges: [], fieldChangesTruncated: true,
  })),
  {
    kind: 'changed', entryId: swordTomb, beforeType: 'worldbook', afterType: 'worldbook', beforeIndex: 58, afterIndex: 58,
    moved: false, fieldChangeCount: 4, fieldChanges: [], fieldChangesTruncated: true,
  },
  { kind: 'added', entryId: signIn, afterType: 'script', afterIndex: 59 },
  { kind: 'removed', entryId: oldRules, beforeType: 'worldbook', beforeIndex: 3 },
];
const assetChanges: ReviewSubmissionDiffTransport['assetChanges'] = people.map(({ assetId, name }, index) => ({
  kind: 'added', assetId, after: { assetId, label: `${name}立绘`, path: `assets/portraits/${String(index + 1).padStart(2, '0')}.webp` },
}));
const textFile = {
  kind: 'changed' as const, beforeIndex: 0, afterIndex: 0, moved: false, contentChanged: true,
  beforeLineCount: 4, afterLineCount: 5, addedLineCount: 2, removedLineCount: 1, beforeByteLength: 98, afterByteLength: 125,
};
const shown = (count: number) => ({ totalCount: count, visibleCount: count, truncated: false });

function reviewDiff(metadata: ReviewSubmissionDetailTransport['diff']): ReviewSubmissionDiffTransport {
  return {
    ...metadata,
    contentVersion: 5,
    packageChanges: [],
    relationChanges: [{
      kind: 'changed', relation: 'dependency', targetId: 'daoyuan.core', beforeRange: '^5.4.0', afterRange: '^5.4.2',
    }],
    entryChanges,
    assetChanges,
    readmeChange: { ...textFile, path: 'README.md' },
    styleChanges: [{ ...textFile, path: stylePath }],
    replacements: [],
    entryLabels: {
      ...Object.fromEntries(people.map(({ entryId, name }) => [entryId, name])),
      [swordTomb]: '剑冢', [signIn]: '宗门签到', [oldRules]: '旧版门规',
    },
    conversions: [{
      beforeType: 'worldbook',
      afterType: 'character',
      entryIds: people.map(({ entryId }) => entryId),
      fields: [
        { kind: 'varies', pointer: '/content/displayName' },
        { kind: 'varies', pointer: '/content/images' },
        { kind: 'added', pointer: '/content/injection', after: { automaticEncounters: false } },
        { kind: 'varies', pointer: '/content/worldbook/content' },
        { kind: 'changed', pointer: '/type', before: 'worldbook', after: 'character' },
      ],
    }],
    sections: {
      packageChanges: { totalCount: 2, visibleCount: 0, truncated: true },
      relationChanges: shown(1),
      entryChanges: shown(entryChanges.length),
      entryFieldChanges: { totalCount: 294, visibleCount: 0, truncated: true },
      valueChanges: { totalCount: 2, visibleCount: 0, truncated: true },
      assetChanges: shown(assetChanges.length),
      styleChanges: shown(1),
    },
  };
}

export const reviewDiffSummary = {
  packageFieldChanges: 2, relationChanges: 1, entryChanges: entryChanges.length, assetChanges: assetChanges.length, textFileChanges: 2,
};

function entry(change: Extract<ReviewDiffChangeTransport, { kind: 'entry' }>['change'], imageLabels: Record<string, string> = {}) {
  return [{ entryId: change.entryId }, { kind: 'entry', contentVersion: 5, change, imageLabels }] as const;
}

const changes: readonly (readonly [ReviewDiffChangeQueryV1, ReviewDiffChangeTransport])[] = [
  [{ section: 'package' }, { kind: 'package', changes: [
    {
      kind: 'changed', pointer: '/summary',
      before: '为《道渊》补全青云宗山门、剑冢与门下弟子设定，门规与总纲沿用旧版，尚未加入任何酒馆助手脚本，弟子均以世界书条目呈现，不参与自动遭遇与绝色榜。',
      after: '为《道渊》补全青云宗山门、剑冢，以及五十八名可遇见的门下弟子；门规与总纲重写，新增宗门签到脚本，弟子改为角色条目并附立绘，不参与自动遭遇。',
    },
    { kind: 'changed', pointer: '/version', before: '5.2.1', after: '5.2.2' },
  ] }],
  ...people.map(({ assetId, entryId, name }, index) => entry({
    ...converted, entryId, beforeIndex: index, afterIndex: index, fields: [
      { kind: 'changed', pointer: '/content/displayName', before: `人物·${name}`, after: name },
      { kind: 'changed', pointer: '/content/images', before: [], after: [{ assetId, theme: name, tags: [] }] },
      { kind: 'added', pointer: '/content/injection', after: { automaticEncounters: false } },
      {
        kind: 'changed', pointer: '/content/worldbook/content',
        before: `${name}，青云宗内门弟子，水灵根，练气九层。\n性情温和寡言，好饮茶。\n佩青云令，逢宗门大比必到场。`,
        after: `姓名：${name}\n身份：青云宗内门弟子\n灵根：水\n境界：练气九层\n性格：温和寡言，好饮茶\n佩青云令，逢宗门大比必到场。`,
      },
      { kind: 'changed', pointer: '/type', before: 'worldbook', after: 'character' },
    ],
  }, { [assetId]: `${name}立绘` })),
  entry({
    kind: 'changed', entryId: swordTomb, beforeType: 'worldbook', afterType: 'worldbook', beforeIndex: 58, afterIndex: 58, moved: false, fields: [
      { kind: 'changed', pointer: '/content/worldbook/constant', before: false, after: true },
      {
        kind: 'changed', pointer: '/content/worldbook/content',
        before: '剑冢位于青云宗后山，葬历代弟子佩剑三千余柄。\n入内须持长老手令，一人一次。\n剑意最盛处立有石碑。\n碑文已不可辨。\n守冢人不通姓名，只问来者求何剑。',
        after: '剑冢位于青云宗后山，葬历代弟子佩剑三千余柄。\n入内须持剑堂手令，每月初一开启。\n剑意最盛处立有石碑。\n碑文已不可辨。\n以残剑叩碑者，可引动剑冢试炼。\n守冢人不通姓名，只问来者求何剑。',
      },
      { kind: 'changed', pointer: '/content/worldbook/insertion_order', before: 100, after: 40 },
      { kind: 'changed', pointer: '/content/worldbook/keys', before: ['剑冢', '禁地'], after: ['剑冢', '试剑', '残剑'] },
    ],
  }),
  entry({ kind: 'added', entryId: signIn, afterIndex: 59, after: { entryId: signIn, type: 'script', content: {
    name: '宗门签到', enabled: true, info: '每日首次对话时发放灵石。', button: { enabled: false, buttons: [] }, data: {},
    export_with: { data: true, button: true },
    content: "// 宗门签到：每日首次对话时为弟子记录灵石。\nconst today = new Date().toISOString().slice(0, 10);\nconst { rewardFor } = await import('https://cdn.example.test/sign.js');\nif (getVariables({ type: 'chat' }).lastSignIn !== today) {\n  insertOrAssignVariables({ lastSignIn: today }, { type: 'chat' });\n}",
  } } }),
  entry({ kind: 'removed', entryId: oldRules, beforeIndex: 3, before: { entryId: oldRules, type: 'worldbook', content: {
    displayName: '旧版门规', images: [], worldbook: { keys: ['门规', '戒律'], content: '一、不得私斗。\n二、不得擅入剑冢。\n三、不得外传心法。' },
  } } }),
  [{ path: 'README.md' }, {
    kind: 'text', path: 'README.md',
    before: '## Snow\n\n### 本次更新（5.2.1）\n- 修订门规', after: '## Snow\n\n### 本次更新（5.2.2）\n- 58 名门下弟子改为角色条目，附立绘\n- 移除旧版门规',
  }],
  [{ path: stylePath }, {
    kind: 'text', path: stylePath,
    before: '.sect-card {\n  color: #e8e0cc;\n}', after: `.sect-card {\n  color: var(--text);\n  background: url("${'data-uri-without-any-break-opportunity'.repeat(4)}");\n}`,
  }],
];

const findings: ReviewSubmissionSectionTransport = {
  kind: 'validation',
  items: [{
    source: 'validation', ruleId: 'script.code', ruleVersion: '1', code: 'script_dynamic_import_unsupported', severity: 'warning', message: 'import()',
    locator: {
      area: 'entries', target: { kind: 'entry', entryId: signIn }, pointer: '/content',
      textRange: { start: { line: 3, column: 29 }, end: { line: 3, column: 71 } },
    },
    relatedLocators: [],
  }],
  total: 1,
  nextOffset: null,
};

export const reviewValidation: ReviewSubmissionDetailTransport['validation'] = {
  rulesetVersion: '2026-09-07.v1',
  summary: { gate: 'passed', errorCount: 0, warningCount: 1, infoCount: 0 },
  findingCount: 1,
  evidence: { isStale: false, staleReasons: [] },
};

/** The reads behind the validation report and version diff of a submission, answered from this data. */
export function reviewDiffCache(submissionId: string, metadata: ReviewSubmissionDetailTransport['diff']) {
  return {
    [unstable_serialize(reviewDataKeys.submissionDiff(submissionId))]: reviewDiff(metadata),
    [unstable_serialize(reviewDataKeys.submissionSection(submissionId, { kind: 'validation', offset: 0 }))]: findings,
    ...Object.fromEntries(changes.map(([query, change]) => [
      unstable_serialize(reviewDataKeys.submissionDiffChange(submissionId, query)), change,
    ])),
  };
}
