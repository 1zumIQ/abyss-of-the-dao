import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/release-presentation/src';

export default {
  packageEntries: {
    // Labels, formats and messages are browser-safe; the release-content
    // views and their stylesheets are client code.
    runtimeKind: (_key, target) => target.includes('/src/ui/') ? 'client' : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
    areaRoots: [
      `${root}/domain`,
      `${root}/messages`,
      `${root}/ui`,
      `${root}/ui/client`,
      // The preview of every entry kind, style and preset, which Registry's release pages and Review share.
      `${root}/ui/client/entry-preview`,
    ],
  },
  allowedEdges: {
    'release-presentation.domain': [
      'domain.dymod',
      'domain.entry-patch',
      'domain.opening',
      'effect-kit.ports',
      'i18n.core',
      'schema.json-pointer',
      'ui.line-diff-model',
    ],
    'release-presentation.messages': ['i18n.core'],
    'release-presentation.ui': [
      'content.template-markdown',
      'content.workshop-identity',
      'domain.assets',
      'domain.dymod',
      'domain.readme-preview',
      'i18n.react',
      'release-presentation.domain',
      'release-presentation.messages',
      'ui.badge',
      'ui.lazy-with-fallback',
      'ui.markdown',
      'ui.template-markdown',
    ],
    'release-presentation.ui.client': [
      'i18n.react',
      'release-presentation.messages',
      'ui.grid-geometry',
      'ui.image-lightbox',
      'ui.reduced-motion',
      'workshop-client.shell',
    ],
    'release-presentation.ui.client.entry-preview': [
      'content.template-markdown',
      'domain.entry-content.facts',
      'domain.entry-patch',
      'domain.opening',
      'domain.tavern',
      'effect-kit.react',
      'i18n.react',
      'modal.entry',
      'modal.entry-info',
      'modal.frame',
      'modal.lore',
      'modal.media',
      'modal.portrait-controls',
      'release-presentation.domain',
      'release-presentation.messages',
      'release-presentation.ui',
      'schema.text',
      'ui.code-block',
      'ui.code-viewer',
      'ui.line-diff',
      'ui.template-source',
    ],
  },
  entryFamilies: {
    'entry-kind-behavior': ['release-presentation.domain', 'release-presentation.ui.client.entry-preview'],
  },
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
