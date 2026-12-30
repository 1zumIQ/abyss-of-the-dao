import { useMemo, type ComponentType, type ReactNode } from 'react';
import type { Root } from 'mdast';
import { Markdown, parseMarkdown, type MarkdownProps, type MarkdownRemarkPlugins } from '@daoyuan/ui/markdown';
import {
  TemplateBranch,
  TemplateCode,
  TemplateCondition,
  TemplateIncludes,
  TemplateIndent,
  TemplateInlineBranch,
  TemplateOutput,
} from './template-elements';

/** What Markdown gives an element beside its own properties. The syntax node stays here: a server render would send it to the browser. */
type SyntaxProps = { node?: unknown; children?: ReactNode };

function withoutNode<Props extends object>(Element: ComponentType<Props>) {
  return function TemplateElement({ node: _node, ...props }: Props & SyntaxProps) {
    return <Element {...props as unknown as Props} />;
  };
}

/** The elements a prepared template's plugin makes of its nodes. */
const templateComponents = {
  'template-code': ({ node: _node, children: _children, ...props }: { source: string } & SyntaxProps) => <TemplateCode {...props} />,
  'template-output': withoutNode(TemplateOutput),
  'template-condition': withoutNode(TemplateCondition),
  'template-branch': withoutNode(TemplateBranch),
  'template-inline-branch': withoutNode(TemplateInlineBranch),
  'template-indent': withoutNode(TemplateIndent),
  'template-includes': withoutNode(TemplateIncludes),
  'template-include': ({ node: _node, name, ...props }: { name: string } & SyntaxProps) => <li {...props}><span>{name}</span></li>,
} satisfies Record<`template-${string}`, (props: never) => ReactNode>;

/** Gives back the source with plugins for its template code, or without any when it has none. */
type PrepareTemplateSource = (source: string) => { source: string; remarkPlugins: MarkdownRemarkPlugins };

/** Render game content with its template code in view and the surface's link and image policy intact. */
export function TemplateMarkdown({
  prepareSource,
  source,
  className,
  components,
  remarkPlugins = [],
  skipHtml = true,
  ...props
}: Omit<MarkdownProps, 'skipHtml'> & {
  skipHtml?: boolean;
  prepareSource: PrepareTemplateSource;
}) {
  const prepared = useMemo(() => prepareSource(source), [prepareSource, source]);
  const outline = prepared.remarkPlugins.length > 0 ? 'c-template-outline' : undefined;
  return (
    <Markdown
      {...props}
      className={[className, outline].filter(Boolean).join(' ')}
      skipHtml={skipHtml}
      source={prepared.source}
      components={{ ...components, ...templateComponents }}
      remarkPlugins={[...prepared.remarkPlugins, ...remarkPlugins]}
    />
  );
}

/** The syntax tree `TemplateMarkdown` draws from the same source and plugins. */
export function parseTemplateMarkdown({ prepareSource, source, remarkPlugins }: Readonly<{
  prepareSource: PrepareTemplateSource;
  source: string;
  remarkPlugins: MarkdownRemarkPlugins;
}>): Root {
  const prepared = prepareSource(source);
  return parseMarkdown(prepared.source, [...prepared.remarkPlugins, ...remarkPlugins]);
}
