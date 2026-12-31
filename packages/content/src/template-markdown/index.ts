import type { Root } from 'mdast';
import type { PluggableList } from 'unified';

import { outlineMarkdown } from './outline';
import { scanTemplate } from './scan';
import { restoreTemplates } from './tree';

export type {
  TemplateBranch,
  TemplateCode,
  TemplateCondition,
  TemplateInclude,
  TemplateIncludes,
  TemplateInlineBranch,
  TemplateInlineCondition,
  TemplateInlineTag,
} from './tree';

function mayHoldTemplateCode(source: string): boolean {
  return source.includes('<%') || source.includes('@@');
}

/** Whether a text holds template code, so that reading it differs from seeing its source. */
export function hasTemplateCode(source: string): boolean {
  return mayHoldTemplateCode(source) && scanTemplate(source).hasTags;
}

/**
 * Markdown for a text with template code, and the plugin that puts the template into the tree parsed from it:
 * conditions around their text, values in their sentence, other code folded. Nothing in it is ever evaluated.
 * A text without template code is returned as it is, with no plugin.
 */
export function prepareTemplateMarkdown(source: string): {
  source: string;
  remarkPlugins: PluggableList;
} {
  if (!mayHoldTemplateCode(source)) return { source, remarkPlugins: [] };
  const template = source.replace(/\r\n?/g, '\n');
  const { text, tokens, hasTags } = scanTemplate(template);
  if (!hasTags) return { source, remarkPlugins: [] };
  return {
    source: outlineMarkdown(text, tokens),
    remarkPlugins: [() => (tree: Root) => restoreTemplates(tree, template, tokens)],
  };
}
