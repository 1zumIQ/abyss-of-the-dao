import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // The custom element and its host mount without React; the Markdown
    // section is a Client Component.
    runtimeKind: (key) => (key === './markdown' ? 'client' : 'browser-safe'),
    toId: (key) => `term-popover.${key.slice(2).replaceAll('/', '.')}`,
    skip: (key) => key === './markdown.css',
    grouping: 'directory',
  },
  allowedEdges: {
    'term-popover.element': ['content.wiki-dataset', 'embed.protocol', 'modal.escape'],
    'term-popover.markdown': [
      'content.template-markdown',
      'effect-kit.react',
      'content.terms.domain',
      'content.terms.markdown-text',
      'content.wiki-dataset',
      'modal.frame',
      'modal.vertical-cover',
      'search.query',
      'term-popover.element',
      'ui.markdown',
      'ui.template-markdown',
      'ui.document-link',
    ],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['term-popover.element', 'term-popover.markdown'],
    'i18n-react-entry-family': ['term-popover.markdown'],
  },
  strictSourceRoots: ['packages/term-popover/src'],
} satisfies WorkspaceBoundaries;
