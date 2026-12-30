import { useMemo, type ComponentPropsWithoutRef } from 'react';
import { createResolvedTermMatcher, resolveTermCandidates } from '@daoyuan/content/terms/domain';
import { defaultMarkdownUrlTransform, type MarkdownComponents } from '@daoyuan/ui/markdown';
import { TemplateMarkdown } from '@daoyuan/ui/template-markdown';
import { MarkdownSharedPassage, MarkdownTermAnchor } from '@daoyuan/term-popover/links';
import { bodyFormats, markdownBodyPlugins, type MarkdownBodyMarks } from './markdown-plugins';
import { buildMarkdownTermCandidates, type MarkdownBodySource } from './terms';
import { isGeneratedLinkUrl, SHARE_HIGHLIGHT_PROTOCOL, TERM_LINK_PROTOCOL } from './markdown-term-links';

function markdownUrlTransform(url: string): string {
  return isGeneratedLinkUrl(url) ? url : defaultMarkdownUrlTransform(url);
}

/** A term link's address: its candidate's encoded ID, then the term as written. */
function parseTermLinkHref(href: string): { encodedId: string; term: string } {
  const [encodedId = '', query] = href.slice(TERM_LINK_PROTOCOL.length).split('?');
  return { encodedId, term: new URLSearchParams(query).get('term') ?? '' };
}

/**
 * A body's text with its terms linked. It holds no state, so a route renders
 * it once on the server and stores it with the page; `MarkdownSection` gives
 * its links their behavior in the browser.
 */
export function MarkdownBody({ source, sharedFragment, searchQuery }: { source: MarkdownBodySource } & MarkdownBodyMarks) {
  const { components, remarkPlugins } = useMemo(() => {
    const candidates = buildMarkdownTermCandidates(source);
    const matcher = createResolvedTermMatcher(candidates);
    const candidateByEncodedId = new Map(candidates.map((candidate) => [encodeURIComponent(candidate.id), candidate]));
    const bodyComponents: MarkdownComponents = {
      a: ({ href = '', children, node: _node, ...anchorProps }: ComponentPropsWithoutRef<'a'> & { node?: unknown }) => {
        if (href.startsWith(SHARE_HIGHLIGHT_PROTOCOL)) {
          return (
            <MarkdownSharedPassage withCommentButton={href === `${SHARE_HIGHLIGHT_PROTOCOL}comment`}>
              {children}
            </MarkdownSharedPassage>
          );
        }
        if (href.startsWith(TERM_LINK_PROTOCOL)) {
          const { encodedId, term } = parseTermLinkHref(href);
          const candidate = candidateByEncodedId.get(encodedId);
          // An author can write such an address too; it names no entry.
          if (!candidate) return <a {...anchorProps} href={href}>{children}</a>;
          return (
            <MarkdownTermAnchor
              {...anchorProps}
              kind={candidate.kind}
              href={candidate.href}
              term={term}
              isAmbiguous={(resolveTermCandidates(term, candidates)?.candidates.length ?? 0) > 1}
            >
              {children}
            </MarkdownTermAnchor>
          );
        }
        return <a {...anchorProps} href={href}>{children}</a>;
      },
    };
    return {
      components: bodyComponents,
      remarkPlugins: markdownBodyPlugins(source.sourceKind, matcher, { sharedFragment, searchQuery }),
    };
  }, [searchQuery, sharedFragment, source]);

  return (
    <TemplateMarkdown
      {...bodyFormats[source.sourceKind]}
      components={components}
      remarkPlugins={remarkPlugins}
      source={source.value}
      urlTransform={markdownUrlTransform}
    />
  );
}
