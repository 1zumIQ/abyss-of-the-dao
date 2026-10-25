import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Message catalogs in `src/ui` stay browser-safe; components are client code.
    runtimeKind: (key) => (
      key === './ui/components' || key.startsWith('./ui/components/') ? 'client' : 'browser-safe'
    ),
    toId: 'capability-directory',
    // The wasm-bindgen output lives outside src; its loader and URL form one entry.
    idMap: {
      './resolver-wasm': 'previewer.resolver-wasm',
      './resolver-wasm-url': 'previewer.resolver-wasm',
    },
    grouping: 'directory',
  },
  allowedEdges: {
    'previewer.domain': [
      'previewer.domain.resolver',
      'domain.registry',
      'domain.mod-content',
      'domain.dymod',
      'domain.tavern',
      'rules.card-manifest-integrity',
      'rules.tavern-projection',
      'rules.tavern-apply',
      'domain.resolution',
      'domain.card-manifest',
    ],
    'previewer.domain.resolver': ['domain.registry', 'domain.resolution', 'domain.tavern', 'previewer.domain'],
    'previewer.ui': ['i18n.core'],
    'previewer.ui.components': [
      'i18n.core',
      'i18n.react',
      'ui.badge',
      'ui.button',
      'ui.cn',
      'ui.help-hint',
      'ui.section-head',
      'previewer.view-model',
      'previewer.ui',
    ],
    'previewer.worker': [
      'domain.dymod',
      'domain.registry',
      'domain.tavern',
      'previewer.domain',
      'previewer.domain.resolver',
      'previewer.resolver-wasm',
      'previewer.view-model',
      'rules.tavern-apply',
      'rules.tavern-projection',
      'schema.canonical-json',
      'schema.text',
      'schema.versioned-envelope',
    ],
    'previewer.view-model': ['domain.dymod', 'previewer.domain'],
  },
  entryFamilies: {
    'schema-entry-family': [
      'previewer.resolver-wasm',
      'previewer.domain',
      'previewer.view-model',
      'previewer.ui.components',
    ],
  },
  srcTopLevelRoots: ['packages/previewer/generated', 'packages/previewer/src'],
  strictSourceRoots: ['packages/previewer/generated', 'packages/previewer/src'],
} satisfies WorkspaceBoundaries;
