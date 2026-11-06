import { defineMessages, translate, translateDiagnosticCode, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import type { ValidationLocatorV1 } from './index';

const copy = defineMessages({
  en: {
    fallback: 'Review this finding at the indicated location and correct the affected content.',
    script_syntax_invalid: 'The script contains a JavaScript syntax error for Tavern Helper. Syntax analysis is incomplete.',
    script_nesting_exceeded: 'The script nests too deeply for complete syntax analysis; simplify the nested expression and validate again.',
    script_inline_end_tag: '</script would end Tavern Helper’s script early. Escape it as <\\/script.',
    script_static_import_unsupported: 'An import declaration loads another module. Confirm Tavern Helper can resolve it. Remote code is not frozen with this submission; mutable references such as @main can change after review. Consider bundling dependencies.',
    script_reexport_unsupported: 'A re-export loads another module. Confirm Tavern Helper can resolve it. Remote code is not frozen with this submission; mutable references such as @main can change after review. Consider bundling dependencies.',
    script_dynamic_import_unsupported: 'import() loads another module at runtime. Confirm Tavern Helper can resolve it. Remote code is not frozen with this submission; mutable references such as @main can change after review. Consider bundling dependencies.',
    entry_recursion_activation_enabled: 'Disable recursive activation to prevent entries from repeatedly triggering one another.',
    character_name_contains_forbidden_character: 'Character names cannot contain colons or underscores. Enter the name directly; a middle dot is allowed.',
    character_keyword_trigger_requires_primary_keyword: 'Add at least one primary keyword to this enabled keyword-triggered Character.',
    character_body_required: 'Add body content to this enabled Character.',
    worldbook_primary_keywords_out_of_range: 'Reduce the primary keyword list to the supported item and character limits.',
    worldbook_secondary_keywords_out_of_range: 'Reduce the secondary keyword list to the supported item and character limits.',
    worldbook_projection_incompatible: 'Review Worldbook settings that cannot be represented by the supported Tavern installation contract.',
    worldbook_vectorized_secondary_filter_incompatible: 'Disable semantic matching or remove secondary-keyword filters; Tavern cannot represent both together.',
    regex_trim_strings_out_of_range: 'Reduce Regex trimStrings to the supported item and character limits.',
    regex_projection_incompatible: 'Review Regex settings that cannot be represented by the supported Tavern installation contract.',
    entry_content_schema_invalid: 'Correct this field to match the required Workshop entry format and value range.',
    submission_schema_invalid: 'Correct this field to match the required submission format and value range.',
    character_injection_dependency_required: 'Add Workshop Character Pool Injection as a direct dependency and choose an available version or range.',
    version_invalid: 'Enter a canonical stable semantic version in major.minor.patch form.',
    version_not_newer: 'Choose a stable version higher than the current base release.',
    dependency_required: 'Add a dependency path to daoyuan.core so the release has a compatible core version.',
    relation_range_invalid: 'Enter a valid semantic version range for this relationship.',
    relation_prerelease_forbidden: 'Remove prerelease comparators; relationship ranges must target stable versions.',
    relation_self_reference: 'Remove this relationship; a package cannot depend on or conflict with itself.',
    relation_target_unknown: 'Select a target present in the trusted dependency directory.',
    relation_overlap: 'Remove this target from either Dependencies or Conflicts; it cannot be both.',
    dependency_candidate_invalid: 'Correct the dependency declarations so this release can be represented in the resolver directory.',
    dependency_graph_unresolvable: 'Adjust the dependency ranges so they resolve to at least one supported core version.',
    resource_count_exceeded: 'Reduce the number of referenced managed images to the release limit.',
    resource_bytes_exceeded: 'Reduce the total size of distinct referenced images to the release limit.',
    asset_unused: 'Remove this unused image or reference it from package content; it will not be included in the release.',
    asset_blob_duplicate: 'Use one asset identity per image file; these separate asset identities contain the same image.',
    worldbook_order_incomplete: 'Arrange every Worldbook and Character entry exactly once in the order list.',
    regex_order_incomplete: 'Arrange every Regex entry exactly once in the order list.',
    script_order_incomplete: 'Arrange every Script entry exactly once in the order list.',
    style_order_incomplete: 'Arrange every style file exactly once in the style order list.',
    archive_path_duplicate: 'Resolve duplicate paths so every file in the submission archive has a unique path.',
    archive_empty: 'Add runtime content or at least one opening preset to the submission.',
    archive_payload_exceeded: 'Reduce the size of entries, the README or styles so the release fits its archive size limits.',
    resource_findings_truncated: 'Resource checking reached its safety limit. Reduce the number of resource references and validate again.',
    resource_destination_empty: 'Add a destination to this resource reference.',
    resource_destination_unsafe: 'Use a safe relative path to a managed image; absolute paths and traversal are not allowed.',
    resource_destination_invalid: 'Use one plain or quoted URL value for this resource destination.',
    unsafe_external_link: 'Use a safe HTTP(S) or mailto destination for this Markdown link.',
    external_image_not_allowed: 'Use a managed image; external, data, and script URLs are not allowed for images or CSS.',
    resource_reference_dangling: 'Choose a managed image that exists in this release or correct the referenced path.',
    readme_parse_failed: 'Correct the README Markdown syntax so resource references can be checked safely.',
    entry_markdown_parse_failed: 'Correct the entry Markdown syntax so resource references can be checked safely.',
    readme_raw_html_forbidden: 'Replace raw HTML in the README with supported Markdown.',
    entry_image_asset_missing: 'Select an existing managed image for this entry image.',
    css_import_forbidden: 'Bundle the imported stylesheet content; CSS @import is not allowed in a submission.',
    css_parse_failed: 'Correct the stylesheet syntax so resource references can be checked safely.',
    'field-invalid': 'This field cannot be imported in its current form; correct its value before importing.',
    'import-field-adjustment': 'This field can be saved in a draft, but needs adjustment after import to meet publication requirements.',
    'compatibility-conversion': 'Review this compatibility conversion and confirm the resulting entry is correct.',
    'text-normalized': 'Review the normalized text to confirm its content is still correct.',
    'field-conflict': 'Resolve the conflicting values in this field before importing.',
    'identity-conflict': 'Resolve the identity conflict before importing this entry.',
    'identity-reassigned': 'Review the reassigned Tavern identity before importing this entry.',
    'duplicate-key': 'Remove or rename the duplicate key before importing.',
    'installation-incompatible': 'This entry uses content that the supported Tavern integration cannot install; review the entry details.',
    'json-syntax': 'Correct the JSON syntax at the indicated source location.',
    'resource-limit': 'Reduce the imported data to fit the supported resource limits.',
    'source-too-large': 'Reduce the source file size before importing.',
    'unsupported-field': 'Remove or correct this unsupported field before importing.',
    'unsupported-root': 'Use a supported Tavern JSON export format.',
    'collection-empty': 'Add at least one entry to the collection before importing.',
    'collection-too-large': 'Reduce the number of entries in this collection before importing.',
    'issues-omitted-warnings': '{value1} additional conversion warnings are not shown.',
    'issues-omitted-errors': '{value1} additional import errors and {value2} conversion warnings are not shown.',
  },
  zh: {
    fallback: '请根据标出的位置检查并修正相关内容。',
    script_syntax_invalid: 'Tavern Helper 的 JavaScript 脚本包含语法错误，语法分析未完成。',
    script_nesting_exceeded: '脚本嵌套过深，无法完成语法分析；请简化嵌套表达式后重新验证。',
    script_inline_end_tag: '</script 会提前结束 Tavern Helper 脚本，请转义为 <\\/script。',
    script_static_import_unsupported: 'import 声明会加载其他模块，请确认 Tavern Helper 能解析该模块。远程代码不随本次提交冻结，@main 等可变引用可能在审查后变化。建议打包依赖。',
    script_reexport_unsupported: '重新导出会加载其他模块，请确认 Tavern Helper 能解析该模块。远程代码不随本次提交冻结，@main 等可变引用可能在审查后变化。建议打包依赖。',
    script_dynamic_import_unsupported: 'import() 会在运行时加载其他模块，请确认 Tavern Helper 能解析该模块。远程代码不随本次提交冻结，@main 等可变引用可能在审查后变化。建议打包依赖。',
    entry_recursion_activation_enabled: '请关闭递归激活，避免条目反复触发彼此。',
    character_name_contains_forbidden_character: '角色名称不能包含冒号或下划线，请直接填写姓名；可以使用间隔号。',
    character_keyword_trigger_requires_primary_keyword: '请为已启用的关键词触发角色添加至少一个主要关键词。',
    character_body_required: '请为已启用的角色填写正文内容。',
    worldbook_primary_keywords_out_of_range: '请减少主关键词数量或长度，使其符合支持的上限。',
    worldbook_secondary_keywords_out_of_range: '请减少次关键词数量或长度，使其符合支持的上限。',
    worldbook_projection_incompatible: '请检查无法按受支持的酒馆安装契约表示的世界书设置。',
    worldbook_vectorized_secondary_filter_incompatible: '请关闭语义匹配或移除次关键词筛选；酒馆无法同时表示这两者。',
    regex_trim_strings_out_of_range: '请减少 Regex trimStrings 的数量或长度，使其符合支持的上限。',
    regex_projection_incompatible: '请检查无法按受支持的酒馆安装契约表示的 Regex 设置。',
    entry_content_schema_invalid: '请修正此字段，使其符合 Workshop 条目的格式和取值范围要求。',
    submission_schema_invalid: '请修正此字段，使其符合提交内容的格式和取值范围要求。',
    character_injection_dependency_required: '请添加 Workshop Character Pool Injection 作为直接依赖，并选择可用版本或范围。',
    version_invalid: '请输入规范的稳定语义化版本号，格式为 major.minor.patch。',
    version_not_newer: '请选择高于当前基础版本的稳定版本号。',
    dependency_required: '请添加通向 daoyuan.core 的依赖路径，以确定兼容的核心版本。',
    relation_range_invalid: '请为此关系填写有效的语义化版本范围。',
    relation_prerelease_forbidden: '请移除预发布版本比较条件；关系范围必须指向稳定版本。',
    relation_self_reference: '请移除此关系；作品不能依赖或冲突于自身。',
    relation_target_unknown: '请选择可信依赖目录中存在的目标。',
    relation_overlap: '请从依赖或冲突中移除此目标；同一目标不能同时属于两者。',
    dependency_candidate_invalid: '请修正依赖声明，使此版本能够表示在依赖解析目录中。',
    dependency_graph_unresolvable: '请调整依赖范围，使其至少能解析到一个受支持的核心版本。',
    resource_count_exceeded: '请减少引用的托管图片数量，使其符合版本上限。',
    resource_bytes_exceeded: '请减小不同引用图片的总大小，使其符合版本上限。',
    asset_unused: '请移除此未使用图片，或在作品内容中引用；该图片不会包含在版本中。',
    asset_blob_duplicate: '请为同一图片文件使用一个资源身份；当前多个身份指向相同图片。',
    worldbook_order_incomplete: '请在排序列表中将每个世界书和角色条目恰好排列一次。',
    regex_order_incomplete: '请在排序列表中将每个 Regex 条目恰好排列一次。',
    script_order_incomplete: '请在排序列表中将每个脚本条目恰好排列一次。',
    style_order_incomplete: '请在样式排序列表中将每个样式文件恰好排列一次。',
    archive_path_duplicate: '请解决重复路径，确保提交包中的每个文件路径唯一。',
    archive_empty: '请在提交中添加运行内容或至少一个开场预设。',
    archive_payload_exceeded: '请减小条目、README 或样式的大小，使版本符合归档大小上限。',
    resource_findings_truncated: '资源检查已达到安全上限。请减少资源引用后重新验证。',
    resource_destination_empty: '请为此资源引用填写目标地址。',
    resource_destination_unsafe: '请使用指向托管图片的安全相对路径；不允许绝对路径或路径跳转。',
    resource_destination_invalid: '资源目标请使用一个普通 URL 值或带引号的 URL 值。',
    unsafe_external_link: '此 Markdown 链接请使用安全的 HTTP(S) 或 mailto 地址。',
    external_image_not_allowed: '请使用托管图片；图片和 CSS 不允许使用外部、data 或 script URL。',
    resource_reference_dangling: '请选择此版本中存在的托管图片，或修正引用路径。',
    readme_parse_failed: '请修正 README Markdown 语法，以便安全检查资源引用。',
    entry_markdown_parse_failed: '请修正条目 Markdown 语法，以便安全检查资源引用。',
    readme_raw_html_forbidden: '请将 README 中的原始 HTML 替换为受支持的 Markdown。',
    entry_image_asset_missing: '请为此条目图片选择现有的托管图片。',
    css_import_forbidden: '请打包导入的样式内容；提交中不允许使用 CSS @import。',
    css_parse_failed: '请修正样式表语法，以便安全检查资源引用。',
    'field-invalid': '此字段当前无法导入；请先修正字段值。',
    'import-field-adjustment': '此字段可以保存在草稿中，但导入后仍需调整才能符合发布要求。',
    'compatibility-conversion': '请检查此兼容性转换，并确认转换后的条目正确。',
    'text-normalized': '请检查规范化后的文本，确认内容仍然正确。',
    'field-conflict': '请先解决此字段中互相冲突的值。',
    'identity-conflict': '请先解决此条目的身份冲突。',
    'identity-reassigned': '导入此条目前，请检查重新分配的酒馆身份。',
    'duplicate-key': '请移除或重命名重复键后再导入。',
    'installation-incompatible': '此条目包含受支持的酒馆集成无法安装的内容；请检查条目详情。',
    'json-syntax': '请根据标出的位置修正 JSON 语法。',
    'resource-limit': '请减少导入数据，使其符合受支持的资源上限。',
    'source-too-large': '请缩小源文件后再导入。',
    'unsupported-field': '请移除或修正此不受支持的字段后再导入。',
    'unsupported-root': '请使用受支持的酒馆 JSON 导出格式。',
    'collection-empty': '请先向集合中添加至少一个条目。',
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
    openingPresets: 'The opening preset is incomplete. Check required fields, duplicate names, and content length.',
    package: 'Basic information is incomplete. Check required fields and formats.',
    version: 'Use a three-part version number, such as 1.2.0.',
    entries: 'This entry is incomplete. Check required fields and formats.',
    assets: 'This image information is incomplete. Select it again or complete the fields.',
    styles: 'This style file does not meet publication requirements. Check its content.',
    readme: 'README does not meet publication requirements. Check its format.',
    relations: 'The dependency or conflict declaration is incomplete. Check its target and version range.',
    content: 'Content is incomplete. Check required fields and formats.',
  },
  zh: {
    displayName: '请填写作品名称，并确认长度符合要求。',
    summary: '请填写作品简介，并确认长度符合要求。',
    slug: 'ID 格式不正确，请使用小写字母、数字和下划线。',
    openingPresets: '开局预设不完整，请检查必填字段、重复名称和内容长度。',
    package: '基本信息不完整，请检查必填项和格式。',
    version: '请使用三段式版本号，例如 1.2.0。',
    entries: '这个条目的内容不完整，请检查必填项和格式。',
    assets: '这张图片的信息不完整，请重新选择或补充。',
    styles: '这个样式文件不符合发布要求，请检查内容。',
    readme: 'README 内容不符合发布要求，请检查格式。',
    relations: '依赖或冲突声明不完整，请检查目标和版本范围。',
    content: '内容不完整，请检查必填项和格式。',
  },
});

const locationCopy = defineMessages({
  en: { located: 'Line {line}, column {column}: {message}' },
  zh: { located: '第 {line} 行第 {column} 列：{message}' },
});

export type FindingPresentation = Readonly<{
  code: string | null | undefined;
  textRange?: Readonly<{ start: Readonly<{ line: number; column: number }> }>;
  locator?: ValidationLocatorV1;
  severity?: 'error' | 'warning' | 'info';
  parameters?: MessageParameters;
}>;

/** UI copy comes only from the explicit code catalog; diagnostics are never inputs. */
export function presentFindingCode(
  finding: FindingPresentation | string | null | undefined,
  locale: Locale,
): string {
  const { code, locator, textRange, parameters, severity }: FindingPresentation =
    typeof finding === 'object' && finding !== null ? finding : { code: finding };
  const range = textRange ?? (locator && 'textRange' in locator ? locator.textRange : undefined);
  let message: string;
  if (code === 'submission_schema_invalid' && locator) {
    const [field] = ('pointer' in locator ? locator.pointer ?? '' : '').split('/').slice(1)
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    const key = locator.area === 'package' && ['displayName', 'summary', 'slug', 'openingPresets'].includes(field ?? '')
      ? field
      : locator.area;
    message = translateDiagnosticCode(schemaCopy, locale, key, 'content');
  } else {
    const key = code === 'field-invalid' && severity === 'warning'
      ? 'import-field-adjustment'
      : code;
    message = translateDiagnosticCode(copy, locale, key, 'fallback', parameters);
  }
  return range
    ? translate(locationCopy, locale, 'located', { line: range.start.line, column: range.start.column, message })
    : message;
}
