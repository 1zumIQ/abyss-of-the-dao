import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => (key === './ui' ? 'client' : 'browser-safe'),
    toId: (key) => `world-map.${key.slice(2)}`,
    skip: (key) => key === './styles.css',
    grouping: 'directory',
  },
  allowedEdges: {
    'world-map.ui': ['effect-kit.lifetime', 'effect-kit.run', 'ui.button', 'ui.cn', 'ui.input', 'ui.reduced-motion', 'world-map.atlas'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['world-map.ui'],
    'i18n-react-entry-family': ['world-map.ui'],
  },
  strictSourceRoots: ['packages/world-map/src'],
} satisfies WorkspaceBoundaries;
