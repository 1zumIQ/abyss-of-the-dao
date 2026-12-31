import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    runtimeKind: (key) => (key === './ui' || key === './ui/opening' ? 'client' : 'browser-safe'),
    toId: (key) => `world-map.${key.slice(2)}`,
    skip: (key) => key === './styles.css',
    grouping: 'directory',
  },
  allowedEdges: {
    'world-map.ui': ['effect-kit.dom', 'effect-kit.lifetime', 'effect-kit.react', 'effect-kit.run', 'schema.versioned-envelope', 'ui.diagnostics', 'ui.document-link', 'ui.lazy-with-fallback', 'ui.messages', 'ui.plain-primary-click', 'ui.reduced-motion', 'world-map.atlas'],
  },
  entryFamilies: {
    'i18n-core-entry-family': ['world-map.ui'],
    'i18n-react-entry-family': ['world-map.ui'],
  },
  strictSourceRoots: ['packages/world-map/src'],
} satisfies WorkspaceBoundaries;
