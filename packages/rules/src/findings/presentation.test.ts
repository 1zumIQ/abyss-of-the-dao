import { describe, expect, it } from 'vitest';

import { presentFindingCode } from './presentation';

describe('deterministic finding presentation', () => {
  it.each([
    ['en', /Fix the content.*location/u, /Line 4, column 2:.*syntax analysis is incomplete/iu],
    ['zh', /修正标出位置/u, /第 4 行第 2 列.*语法分析未完成/u],
  ] as const)('localizes fallback guidance and direct text positions in %s', (locale, fallback, positioned) => {
    const unknown = presentFindingCode('future_private_reason', locale);
    expect(unknown).toMatch(fallback);
    expect(unknown).not.toContain('future_private_reason');
    expect(presentFindingCode({ code: 'script_syntax_invalid', textRange: { start: { line: 4, column: 2 } } }, locale))
      .toMatch(positioned);
  });

  it.each([
    ['script_nesting_exceeded', /too deeply to analyze/iu, /无法分析/u],
    ['script_inline_end_tag', /<\\\/script/u, /<\\\/script/u],
    ['resource_reference_dangling', /managed image/iu, /托管图片/u],
    ['relation_range_invalid', /version range/iu, /版本范围/u],
    ['resource_count_exceeded', /1024 uploaded images/u, /1024 张已上传图片/u],
    ['resource_bytes_exceeded', /1024 MiB/u, /1024 MiB/u],
    ['asset_unused', /unused image/iu, /未使用图片/u],
    ['version_not_newer', /higher/iu, /高于/u],
    ['entry_recursion_activation_enabled', /Disable recursive activation/u, /关闭递归激活/u],
    ['character_pool_dlc_dependency_required', /Workshop Injection DLC.*direct dependency/u, /创意工坊注入 DLC.*直接依赖/u],
    ['relation_target_card_component', /daoyuan\.core.*Workshop Injection DLC/u, /daoyuan\.core.*创意工坊注入 DLC/u],
    ['replacement_conflict', /change this field differently/u, /修改不同/u],
  ] as const)('presents known code %s in both languages', (code, en, zh) => {
    expect(presentFindingCode(code, 'en')).toMatch(en);
    expect(presentFindingCode(code, 'zh')).toMatch(zh);
  });

  it.each([
    'replacement_self_target',
    'replacement_owner_dependency_missing',
    'replacement_script_target_invalid',
    'replacement_owner_unavailable',
    'replacement_target_missing',
    'replacement_target_kind_mismatch',
    'replacement_target_is_replacement',
    'replacement_original_unavailable',
    'replacement_patch_operation_failed',
    'replacement_identity_changed',
    'replacement_content_invalid',
    'replacement_conflict',
    'replacement_merged_content_invalid',
  ])('presents replacement finding %s in both languages', (code) => {
    for (const locale of ['en', 'zh'] as const) {
      expect(presentFindingCode(code, locale)).not.toBe(presentFindingCode(undefined, locale));
    }
  });

  it.each(['script_static_import_unsupported', 'script_reexport_unsupported', 'script_dynamic_import_unsupported'])('keeps mutable reference guidance for %s', (code) => {
    expect(presentFindingCode(code, 'en')).toMatch(/isn’t locked.*@main.*may change.*bundle/u);
    expect(presentFindingCode(code, 'zh')).toMatch(/不锁定版本.*@main.*可能变动.*打包依赖/u);
  });

  it('uses the same field guidance and position from a formal locator', () => {
    const summary = { code: 'submission_schema_invalid', locator: {
      area: 'package' as const, target: { kind: 'package' as const }, pointer: '/summary',
    } };
    expect(presentFindingCode(summary, 'en')).toMatch(/description.*length limit/u);
    expect(presentFindingCode(summary, 'zh')).toMatch(/作品简介.*长度/u);
    const positioned = { code: 'script_syntax_invalid', locator: {
      area: 'entries' as const, target: { kind: 'entry' as const, entryId: 'entry_test' },
      textRange: { start: { line: 3, column: 5 }, end: { line: 3, column: 6 } },
    } };
    expect(presentFindingCode(positioned, 'zh')).toMatch(/第 3 行第 5 列.*语法分析未完成/u);
    expect(presentFindingCode({ ...positioned, textRange: { start: { line: 7, column: 2 } } }, 'en'))
      .toMatch(/Line 7, column 2:.*syntax analysis is incomplete/iu);
  });

  it('distinguishes import errors from fields allowed to remain in a draft', () => {
    const oversized = { code: 'entry-too-large', parameters: { value1: '6 MiB' } };
    expect(presentFindingCode(oversized, 'zh')).toMatch(/6 MiB.*元数据/u);
    expect(presentFindingCode(oversized, 'en')).toMatch(/6 MiB.*metadata/u);
    expect(presentFindingCode({ code: 'field-invalid', severity: 'error' }, 'en')).toMatch(/before importing/u);
    expect(presentFindingCode({ code: 'field-invalid', severity: 'warning' }, 'en')).toMatch(/saved as a draft/u);
    expect(presentFindingCode({ code: 'field-invalid', severity: 'warning' }, 'zh')).toMatch(/存为草稿/u);
    expect(presentFindingCode({ code: 'issues-omitted-errors', parameters: { value1: 4, value2: 7 } }, 'zh'))
      .toMatch(/4.*错误.*7.*警告/u);
  });

  it('does not guess a reason from an unknown code’s prefix or substring', () => {
    for (const locale of ['en', 'zh'] as const) {
      const fallback = presentFindingCode(undefined, locale);
      for (const code of ['script_syntax_future', 'future_asset_issue', 'constructor', '__proto__']) {
        expect(presentFindingCode(code, locale)).toBe(fallback);
      }
    }
  });
});
