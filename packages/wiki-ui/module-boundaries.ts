import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

const root = 'packages/wiki-ui/src';

export default {
  packageEntries: {
    // Wiki presentation atoms and shared views are client code; stylesheets serve the App's global sheet.
    // Public route typing is browser-safe.
    runtimeKind: (_key, target) => target.includes('/src/routing/') ? 'browser-safe' : 'client',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'wiki-ui.shell': ['ui.button', 'ui.cn', 'ui.intent-prefetch-link'],
    'wiki-ui.character': [
      'content.character.domain',
      'content.modal.portrait-controls',
      'i18n.core',
      'i18n.react',
      'wiki-ui.search',
    ],
    'wiki-ui.search': ['search.query', 'ui.cn', 'ui.input'],
    'wiki-ui.terms': [
      'content.terms.popover.markdown',
      'ui.intent-prefetch-link',
      'wiki-ui.search',
    ],
  },
  srcTopLevelRoots: [root],
  strictSourceRoots: [root],
} satisfies WorkspaceBoundaries;
