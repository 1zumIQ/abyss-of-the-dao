import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The custom element and its host mount without React; the Markdown
    // section is a Client Component, and the body it holds renders on the server.
    runtimeKind: (key) => {
      if (key.startsWith('./body')) return 'component';
      return key === './element' ? 'browser-safe' : 'client';
    },
    toId: (key) => `term-popover.${key.slice(2).replaceAll('/', '.')}`,
    skip: (key) => key === './markdown.css',
    grouping: 'directory',
  },
  allowedEdges: {
    'term-popover.element': ['content.wiki-dataset', 'embed.protocol', 'modal.escape'],
    'term-popover.body': [
      'content.template-markdown',
      'content.terms.domain',
      'content.terms.markdown-text',
      'content.wiki-dataset',
      'search.query',
      'term-popover.links',
      'ui.markdown',
      'ui.template-markdown',
    ],
    'term-popover.links': ['content.wiki-dataset', 'ui.document-link'],
    'term-popover.markdown': [
      'content.terms.domain',
      'content.wiki-dataset',
      'effect-kit.ports',
      'effect-kit.react',
      'effect-kit.run',
      'modal.frame',
      'modal.layout',
      'term-popover.body',
      'term-popover.element',
      'term-popover.links',
      'ui.document-link',
      'ui.lazy-with-fallback',
    ],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['term-popover.element', 'term-popover.markdown'],
    'i18n-react-entry-family': ['term-popover.markdown'],
  },
  strictSourceRoots: ['packages/term-popover/src'],
} satisfies WorkspaceBoundaries;
