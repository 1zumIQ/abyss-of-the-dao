import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { translate } from '@daoyuan/i18n/core';
import { copy, presentFindingCode } from './presentation';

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
    'script_nesting_exceeded',
    'script_inline_end_tag',
    'resource_reference_dangling',
    'relation_range_invalid',
    'resource_count_exceeded',
    'resource_bytes_exceeded',
    'asset_unused',
    'version_not_newer',
    'entry_recursion_activation_enabled',
    'character_pool_dlc_dependency_required',
    'relation_target_card_component',
    'replacement_conflict',
  ] as const)('presents known code %s in both languages', (code) => {
    for (const locale of ['en', 'zh'] as const) {
      expect(presentFindingCode(code, locale)).toBe(translate(copy, locale, code, {
        value1: code === 'resource_bytes_exceeded'
          ? WORKSHOP_DYMOD_LIMITS.releaseImageBytes / (1024 * 1024)
          : WORKSHOP_DYMOD_LIMITS.imageCount,
      }));
    }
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

  it.each(['script_static_import_unsupported', 'script_reexport_unsupported', 'script_dynamic_import_unsupported'] as const)('keeps mutable reference guidance for %s', (code) => {
    for (const locale of ['en', 'zh'] as const) {
      expect(presentFindingCode(code, locale)).toBe(copy[locale][code]);
    }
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

  it('adds the measured size or count and its limit to the guidance', () => {
    const files = { code: 'archive_file_count_exceeded', measurement: { unit: 'files' as const, used: 4_610, limit: 4_608 } };
    expect(presentFindingCode(files, 'en')).toMatch(/4,610 of 4,608 files/u);
    expect(presentFindingCode(files, 'zh')).toMatch(/4,610 个文件.*4,608/u);
    const bytes = { code: 'archive_manifest_exceeded', measurement: { unit: 'bytes' as const, used: 4_194_305, limit: 4_194_304 } };
    expect(presentFindingCode(bytes, 'en')).toMatch(/4,194,305 of 4,194,304 bytes/u);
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
