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
    ],
  },
  allowedEdges: {
    'release-presentation.domain': ['domain.dymod', 'domain.opening', 'i18n.core'],
    'release-presentation.messages': ['i18n.core'],
    'release-presentation.ui': [
      'content.template-markdown',
      'content.workshop-identity',
      'domain.dymod',
      'domain.opening',
      'domain.readme-preview',
      'i18n.react',
      'release-presentation.domain',
      'release-presentation.messages',
      'ui.badge',
      'ui.markdown',
      'ui.template-markdown',
    ],
    'release-presentation.ui.client': [
      'i18n.react',
      'modal.media',
      'modal.portrait-controls',
      'release-presentation.messages',
      'ui.dialog',
      'workshop-client.shell',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
