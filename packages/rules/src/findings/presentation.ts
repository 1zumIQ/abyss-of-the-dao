import { jsonPointerSegments } from '@daoyuan/schema/json-pointer';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { defineMessages, translate, translateDiagnosticCode, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import type { FindingMeasurement, ValidationLocatorV1 } from './index';

export const copy = defineMessages({
  en: {
    fallback: 'Fix the content at the indicated location.',
    script_syntax_invalid: 'The script has a JavaScript syntax error. Syntax analysis is incomplete.',
    script_nesting_exceeded: 'The script nests too deeply to analyze. Simplify the nested expression and validate again.',
    script_inline_end_tag: '</script would end the script early. Escape it as <\\/script.',
    script_static_import_unsupported: 'This import loads external code, which isn’t locked at submission (e.g., @main may change). Confirm Tavern Helper can load it, or bundle the dependency.',
    script_reexport_unsupported: 'This re-export loads external code, which isn’t locked at submission (e.g., @main may change). Confirm Tavern Helper can load it, or bundle the dependency.',
    script_dynamic_import_unsupported: 'import() loads external code at runtime, which isn’t locked at submission (e.g., @main may change). Confirm Tavern Helper can load it, or bundle the dependency.',
    entry_recursion_activation_enabled: 'Disable recursive activation so entries don’t trigger each other repeatedly.',
    character_name_contains_forbidden_character: 'Remove colons and underscores from the name. A middle dot is allowed.',
    character_keyword_trigger_requires_primary_keyword: 'Add at least one primary keyword to this enabled keyword-triggered Character.',
    character_body_required: 'Add body content to this enabled Character.',
    worldbook_primary_keywords_out_of_range: 'Shorten the primary keyword list to the item and character limits.',
    worldbook_secondary_keywords_out_of_range: 'Shorten the secondary keyword list to the item and character limits.',
    worldbook_projection_incompatible: 'Review worldbook settings that Tavern doesn’t support.',
    worldbook_vectorized_secondary_filter_incompatible: 'Disable semantic matching or remove secondary-keyword filters; Tavern can’t use both.',
    regex_trim_strings_out_of_range: 'Shorten Regex trimStrings to the item and character limits.',
    regex_projection_incompatible: 'Review Regex settings that Tavern doesn’t support.',
    entry_content_schema_invalid: 'Fix this field’s format or value range.',
    submission_schema_invalid: 'Fix this field’s format or value range.',
    character_injection_dependency_required: 'Add Workshop Injection as a direct dependency with an available version or range.',
    character_pool_dlc_dependency_required: 'Add the official Workshop Injection DLC as a direct dependency with an available version or range.',
    relation_target_card_component: 'Card components no longer exist. Depend on daoyuan.core, or on the Workshop Injection DLC if dynamic draws are required.',
    replacement_self_target: 'Edit this entry directly; a replacement can’t target its own package.',
    replacement_owner_dependency_missing: 'Add the target’s owner as a direct dependency.',
    replacement_script_target_invalid: 'Pin the script owner (core or work) to the exact version being reviewed.',
    replacement_owner_unavailable: 'Adjust the dependency range on the target’s owner to include an available version.',
    replacement_target_missing: 'Choose a target present in the review version or pin its owner to a version that has it.',
    replacement_target_kind_mismatch: 'Choose a target of the same entry type.',
    replacement_target_is_replacement: 'Target the entry that its owner adds, not another replacement.',
    replacement_original_unavailable: 'The target’s original isn’t available, so this replacement can’t be checked. Choose another target or version range.',
    replacement_text_base_mismatch: 'This text edit uses a different original. Select its authoring version or recreate the edit on the current body.',
    replacement_text_invalid: 'Check the text patch against the original, and ensure JSON Patch doesn’t also edit the body.',
    replacement_patch_operation_failed: 'Edit the replacement again; it no longer applies to the target’s original.',
    replacement_identity_changed: 'Restore this field; a replacement can’t change what identifies its target.',
    replacement_content_invalid: 'Fix this field’s format or value range in the replaced entry.',
    replacement_conflict: 'These replacements change this field differently. Keep one of the changes.',
    replacement_merged_content_invalid: 'These replacements are valid alone but produce invalid content together. Combine or adjust them.',
    version_invalid: 'Enter a canonical stable version (major.minor.patch).',
    version_not_newer: 'Choose a stable version higher than the current release.',
    dependency_required: 'Add a dependency path to daoyuan.core so the release has a compatible core version.',
    relation_range_invalid: 'Enter a valid semantic version range.',
    relation_prerelease_forbidden: 'Remove prerelease comparators; ranges must target stable versions.',
    relation_self_reference: 'Remove this relationship; a package can’t depend on or conflict with itself.',
    relation_target_unknown: 'Select a target from the trusted dependency directory.',
    relation_overlap: 'Remove this target from Dependencies or Conflicts; it can’t be in both.',
    dependency_candidate_invalid: 'Fix the dependency declarations so the resolver can represent this release.',
    dependency_graph_unresolvable: 'Adjust dependency ranges so they resolve to at least one supported core version.',
    resource_count_exceeded: 'Each release can reference up to {value1} uploaded images, including the cover.',
    resource_bytes_exceeded: 'Referenced images can total up to {value1} MiB per release after conversion to WebP.',
    asset_unused: 'Remove this unused image or reference it; otherwise it is left out of the release.',
    asset_blob_duplicate: 'Use one asset per image file; these assets contain the same image.',
    worldbook_order_incomplete: 'List every Worldbook and Character entry exactly once in the order.',
    regex_order_incomplete: 'List every Regex entry exactly once in the order.',
    script_order_incomplete: 'List every Script entry exactly once in the order.',
    style_order_incomplete: 'List every style file exactly once in the style order.',
    archive_path_duplicate: 'Give every file in the submission a unique path.',
    archive_empty: 'Add runtime content or at least one opening preset.',
    archive_payload_exceeded: 'Reduce entries, the README, or styles to fit the archive size limits.',
    archive_file_exceeded: 'Reduce this file. In the release, each image link becomes the image’s full published address.',
    archive_file_count_exceeded: 'Reduce entries or styles. Each one, the README, and the manifest is a file in the release.',
    archive_manifest_exceeded: 'Shorten opening presets, or reduce entries, styles, or images. The release manifest holds the presets and lists every file and image.',
    archive_size_exceeded: 'Reduce entries, opening presets, the README, or styles. Together with the release manifest, they exceed the archive size limit.',
    resource_findings_truncated: 'Resource checks hit their safety limit. Reduce resource references and validate again.',
    resource_destination_empty: 'Add a destination to this resource reference.',
    resource_destination_unsafe: 'Use a safe relative path to a managed image; absolute paths and traversal are not allowed.',
    resource_destination_invalid: 'Use one plain or quoted URL as the destination.',
    unsafe_external_link: 'Use a safe HTTP(S) or mailto link.',
    external_image_not_allowed: 'Use a managed image; external, data, and script URLs aren’t allowed for images or CSS.',
    resource_reference_dangling: 'Choose a managed image in this release or fix the path.',
    readme_parse_failed: 'Fix the README Markdown syntax so resource references can be checked.',
    entry_markdown_parse_failed: 'Fix the entry Markdown syntax so resource references can be checked.',
    readme_raw_html_forbidden: 'Replace raw HTML in the README with supported Markdown.',
    entry_image_asset_missing: 'Select an existing managed image.',
    css_import_forbidden: 'Bundle the imported stylesheet; CSS @import isn’t allowed.',
    css_parse_failed: 'Fix the stylesheet syntax so resource references can be checked.',
    'field-invalid': 'Fix this field’s value before importing.',
    'entry-too-large': 'Each entry must fit within {value1} after conversion, including its metadata.',
    'string-too-large': 'Each JSON string can be up to {value1} in UTF-8.',
    'import-field-adjustment': 'This field can be saved as a draft but needs adjusting before publication.',
    'compatibility-conversion': 'Check that the converted entry is correct.',
    'text-normalized': 'Check that the normalized text is still correct.',
    'field-conflict': 'Resolve the conflicting values before importing.',
    'identity-conflict': 'Resolve the identity conflict before importing this entry.',
    'identity-reassigned': 'Review the reassigned Tavern identity before importing this entry.',
    'duplicate-key': 'Remove or rename the duplicate key before importing.',
    'installation-incompatible': 'Tavern can’t install some of this entry’s content. Review the entry.',
    'json-syntax': 'Fix the JSON syntax at the indicated location.',
    'resource-limit': 'Reduce the imported data to fit resource limits.',
    'source-too-large': 'Reduce the source file size before importing.',
    'unsupported-field': 'Remove or fix this unsupported field before importing.',
    'unsupported-root': 'Use a supported Tavern JSON export.',
    'collection-empty': 'Add at least one entry before importing.',
    'collection-too-large': 'Reduce the entries in this collection before importing.',
    'issues-omitted-warnings': '{value1} more conversion warnings not shown.',
    'issues-omitted-errors': '{value1} more import errors and {value2} conversion warnings not shown.',
  },
  zh: {
    fallback: '请修正标出位置的内容。',
    script_syntax_invalid: '脚本包含 JavaScript 语法错误，语法分析未完成。',
    script_nesting_exceeded: '脚本嵌套过深，无法分析；请简化嵌套表达式后重新校验。',
    script_inline_end_tag: '</script 会提前结束脚本，请转义为 <\\/script。',
    script_static_import_unsupported: '此导入会加载外部代码，提交后不锁定版本（如 @main 可能变动）。请确认酒馆助手可加载，或直接打包依赖。',
    script_reexport_unsupported: '此重新导出会加载外部代码，提交后不锁定版本（如 @main 可能变动）。请确认酒馆助手可加载，或直接打包依赖。',
    script_dynamic_import_unsupported: 'import() 会在运行时加载外部代码，提交后不锁定版本（如 @main 可能变动）。请确认酒馆助手可加载，或直接打包依赖。',
    entry_recursion_activation_enabled: '请关闭递归激活，避免条目反复触发彼此。',
    character_name_contains_forbidden_character: '请删除名称中的冒号或下划线；可以使用间隔号。',
    character_keyword_trigger_requires_primary_keyword: '请为此已启用的关键词触发角色添加至少一个主关键词。',
    character_body_required: '请为此已启用的角色填写正文。',
    worldbook_primary_keywords_out_of_range: '请减少主关键词数量或长度，使其不超过上限。',
    worldbook_secondary_keywords_out_of_range: '请减少次关键词数量或长度，使其不超过上限。',
    worldbook_projection_incompatible: '请检查酒馆不支持的世界书设置。',
    worldbook_vectorized_secondary_filter_incompatible: '请关闭语义匹配或移除次关键词筛选；酒馆无法同时使用两者。',
    regex_trim_strings_out_of_range: '请减少正则 trimStrings 的数量或长度，使其不超过上限。',
    regex_projection_incompatible: '请检查酒馆不支持的正则设置。',
    entry_content_schema_invalid: '请修正此字段的格式或取值范围。',
    submission_schema_invalid: '请修正此字段的格式或取值范围。',
    character_injection_dependency_required: '请将创意工坊注入添加为直接依赖，并选择可用版本或范围。',
    character_pool_dlc_dependency_required: '请将官方创意工坊注入 DLC 添加为直接依赖，并选择可用版本或范围。',
    relation_target_card_component: '卡组件已不再存在。请依赖 daoyuan.core；必须动态抽取时可依赖创意工坊注入 DLC。',
    replacement_self_target: '请直接编辑此条目；替换不能指向自身作品。',
    replacement_owner_dependency_missing: '请将目标的所属作品添加为直接依赖。',
    replacement_script_target_invalid: '请将脚本所属核心或作品固定为当前审核版本。',
    replacement_owner_unavailable: '请调整对目标所属作品的依赖范围，使其包含可用版本。',
    replacement_target_missing: '请选择审核版本中存在的目标，或固定为包含该目标的版本。',
    replacement_target_kind_mismatch: '请选择同一类型的目标条目。',
    replacement_target_is_replacement: '请指向所属作品新增的条目，而不是另一个替换。',
    replacement_original_unavailable: '目标的原始内容不可用，无法检查此替换。请选择其他目标或版本范围。',
    replacement_text_base_mismatch: '文本补丁的创作基线与当前原文不符。请选择创作时的版本，或基于当前原文重新修改。',
    replacement_text_invalid: '请核对文本补丁与原文，并确保 JSON Patch 未同时修改正文。',
    replacement_patch_operation_failed: '请重新编辑此替换；它已无法应用到目标的原始内容。',
    replacement_identity_changed: '请恢复此字段；替换不能更改标识目标的字段。',
    replacement_content_invalid: '请修正替换后条目中此字段的格式或取值范围。',
    replacement_conflict: '这些替换对此字段的修改不同，请只保留其中一项。',
    replacement_merged_content_invalid: '这些替换单独有效，但合并后内容无效。请合并或调整它们。',
    version_invalid: '请输入规范的稳定版本号（major.minor.patch）。',
    version_not_newer: '请选择高于当前版本的稳定版本号。',
    dependency_required: '请添加通向 daoyuan.core 的依赖路径，以确定兼容的核心版本。',
    relation_range_invalid: '请填写有效的语义化版本范围。',
    relation_prerelease_forbidden: '请移除预发布比较条件；范围必须指向稳定版本。',
    relation_self_reference: '请移除此关系；作品不能依赖自身或与自身冲突。',
    relation_target_unknown: '请从可信依赖目录中选择目标。',
    relation_overlap: '请从依赖或冲突中移除此目标；不能同时属于两者。',
    dependency_candidate_invalid: '请修正依赖声明，确保版本可被解析。',
    dependency_graph_unresolvable: '请调整依赖范围，使其至少解析到一个受支持的核心版本。',
    resource_count_exceeded: '每个版本最多可引用 {value1} 张已上传图片（含封面）。',
    resource_bytes_exceeded: '每个版本引用的图片转为 WebP 后，总大小不能超过 {value1} MiB。',
    asset_unused: '请移除此未使用图片或在内容中引用；否则不会包含在版本中。',
    asset_blob_duplicate: '同一图片文件请只使用一个资源；这些资源是相同图片。',
    worldbook_order_incomplete: '请在排序中列出全部世界书与角色条目，且勿重复。',
    regex_order_incomplete: '请在排序中列出全部正则条目，且勿重复。',
    script_order_incomplete: '请在排序中列出全部脚本条目，且勿重复。',
    style_order_incomplete: '请在样式排序中列出全部样式文件，且勿重复。',
    archive_path_duplicate: '请确保提交中的每个文件路径唯一。',
    archive_empty: '请添加运行内容或至少一个开局预设。',
    archive_payload_exceeded: '请减小条目、README 或样式的大小，使其不超过归档上限。',
    archive_file_exceeded: '请减小此文件。发布时，每个图片链接都会替换为图片的完整发布地址。',
    archive_file_count_exceeded: '请减少条目或样式。每个条目、样式、README 和清单在版本中各占一个文件。',
    archive_manifest_exceeded: '请缩短开局预设，或减少条目、样式或图片。版本清单包含全部预设，并列出每个文件和图片。',
    archive_size_exceeded: '请减小条目、开局预设、README 或样式。它们与版本清单合计超过归档上限。',
    resource_findings_truncated: '资源检查已达安全上限。请减少资源引用后重新校验。',
    resource_destination_empty: '请为此资源引用填写目标地址。',
    resource_destination_unsafe: '请使用指向托管图片的安全相对路径；不允许绝对路径或路径跳转。',
    resource_destination_invalid: '目标请使用一个普通或带引号的 URL。',
    unsafe_external_link: '链接请使用安全的 HTTP(S) 或 mailto 地址。',
    external_image_not_allowed: '请使用托管图片；图片和 CSS 不允许使用外部、data 或 script URL。',
    resource_reference_dangling: '请选择此版本中存在的托管图片，或修正引用路径。',
    readme_parse_failed: '请修正 README 的 Markdown 语法，以便检查资源引用。',
    entry_markdown_parse_failed: '请修正条目的 Markdown 语法，以便检查资源引用。',
    readme_raw_html_forbidden: '请将 README 中的原始 HTML 替换为受支持的 Markdown。',
    entry_image_asset_missing: '请选择现有的托管图片。',
    css_import_forbidden: '请打包导入的样式；不允许使用 CSS @import。',
    css_parse_failed: '请修正样式表语法，以便检查资源引用。',
    'field-invalid': '请先修正此字段值再导入。',
    'entry-too-large': '转换后每个条目最多占用 {value1}，包括条目的元数据。',
    'string-too-large': '每个 JSON 字符串按 UTF-8 编码计算，不能超过 {value1}。',
    'import-field-adjustment': '此字段可存为草稿，但发布前仍需调整。',
    'compatibility-conversion': '请确认转换后的条目正确。',
    'text-normalized': '请确认规范化后的文本仍然正确。',
    'field-conflict': '导入前请先解决此字段的值冲突。',
    'identity-conflict': '导入前请先解决此条目的身份冲突。',
    'identity-reassigned': '导入此条目前，请检查重新分配的酒馆身份。',
    'duplicate-key': '请移除或重命名重复键后再导入。',
    'installation-incompatible': '酒馆无法安装此条目的部分内容，请检查条目。',
    'json-syntax': '请修正标出位置的 JSON 语法。',
    'resource-limit': '请减少导入数据，使其不超过资源上限。',
    'source-too-large': '请缩小源文件后再导入。',
    'unsupported-field': '请移除或修正此不支持的字段后再导入。',
    'unsupported-root': '请使用受支持的酒馆 JSON 导出。',
    'collection-empty': '导入前请至少添加一个条目。',
    'collection-too-large': '请减少集合中的条目数量后再导入。',
    'issues-omitted-warnings': '另有 {value1} 条转换警告未显示。',
    'issues-omitted-errors': '另有 {value1} 条导入错误和 {value2} 条转换警告未显示。',
  },
});

const schemaCopy = defineMessages({
  en: {
    displayName: 'Enter a work name within the length limit.',
    summary: 'Enter a work description within the length limit.',
    slug: 'Invalid ID format. Use lowercase letters, numbers, and underscores.',
    openingPresets: 'Incomplete opening preset. Check required fields, duplicate names, and length.',
    package: 'Incomplete basic information. Check required fields and formats.',
    version: 'Use a three-part version number, such as 1.2.0.',
    entries: 'Incomplete entry. Check required fields and formats.',
    assets: 'Incomplete image details. Select it again or fill in the fields.',
    styles: 'Style file doesn’t meet publication requirements. Check its content.',
    readme: 'README doesn’t meet publication requirements. Check its format.',
    relations: 'Incomplete dependency or conflict. Check its target and version range.',
    content: 'Content is incomplete. Check required fields and formats.',
  },
  zh: {
    displayName: '请填写作品名称，长度需符合要求。',
    summary: '请填写作品简介，长度需符合要求。',
    slug: 'ID 格式不正确，请使用小写字母、数字和下划线。',
    openingPresets: '开局预设不完整，请检查必填字段、重复名称和内容长度。',
    package: '基本信息不完整，请检查必填项和格式。',
    version: '请使用三段式版本号，例如 1.2.0。',
    entries: '条目不完整，请检查必填项和格式。',
    assets: '图片信息不完整，请重新选择或补充。',
    styles: '样式文件不符合发布要求，请检查内容。',
    readme: 'README 内容不符合发布要求，请检查格式。',
    relations: '依赖或冲突声明不完整，请检查目标和版本范围。',
    content: '内容不完整，请检查必填项和格式。',
  },
});

const locationCopy = defineMessages({
  en: { located: 'Line {line}, column {column}: {message}' },
  zh: { located: '第 {line} 行第 {column} 列：{message}' },
});

const measurementCopy = defineMessages({
  en: {
    bytes: '{message} Current size: {used} of {limit} bytes.',
    files: '{message} Current count: {used} of {limit} files.',
  },
  zh: {
    bytes: '{message}当前 {used} 字节，上限 {limit} 字节。',
    files: '{message}当前 {used} 个文件，上限 {limit} 个。',
  },
});

export type FindingPresentation = Readonly<{
  code: string | null | undefined;
  textRange?: Readonly<{ start: Readonly<{ line: number; column: number }> }>;
  locator?: ValidationLocatorV1;
  severity?: 'error' | 'warning' | 'info';
  measurement?: FindingMeasurement;
  parameters?: MessageParameters;
}>;

/** UI copy comes only from the explicit code catalog; diagnostics are never inputs. */
export function presentFindingCode(
  finding: FindingPresentation | string | null | undefined,
  locale: Locale,
): string {
  const { code, locator, textRange, measurement, parameters, severity }: FindingPresentation =
    typeof finding === 'object' && finding !== null ? finding : { code: finding };
  const range = textRange ?? (locator && 'textRange' in locator ? locator.textRange : undefined);
  let message: string;
  if (code === 'submission_schema_invalid' && locator) {
    const [field] = jsonPointerSegments('pointer' in locator ? locator.pointer : undefined);
    const key = locator.area === 'package' && ['displayName', 'summary', 'slug', 'openingPresets'].includes(field ?? '')
      ? field
      : locator.area;
    message = translateDiagnosticCode(schemaCopy, locale, key, 'content');
  } else {
    const key = code === 'field-invalid' && severity === 'warning'
      ? 'import-field-adjustment'
      : code;
    const values = key === 'resource_count_exceeded'
      ? { value1: WORKSHOP_DYMOD_LIMITS.imageCount }
      : key === 'resource_bytes_exceeded'
        ? { value1: WORKSHOP_DYMOD_LIMITS.releaseImageBytes / (1024 * 1024) }
        : parameters;
    message = translateDiagnosticCode(copy, locale, key, 'fallback', values);
  }
  if (measurement) {
    message = translate(measurementCopy, locale, measurement.unit, {
      message,
      used: measurement.used.toLocaleString(locale),
      limit: measurement.limit.toLocaleString(locale),
    });
  }
  return range
    ? translate(locationCopy, locale, 'located', { line: range.start.line, column: range.start.column, message })
    : message;
}
