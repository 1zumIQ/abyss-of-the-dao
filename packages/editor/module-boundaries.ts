import type { WorkspaceBoundaries } from '../../tooling/verification/module-boundaries/workspaces.ts';

export default {
  packageEntries: {
    // Reusable editor components are client code; the draft change model,
    // command contracts and localized local entry checks are browser-safe.
    runtimeKind: (key) => key.startsWith('./ui/components/') ? 'client' : 'browser-safe',
    toId: 'capability-directory',
    grouping: 'directory',
  },
  allowedEdges: {
    'editor.ui': ['domain.mod-content', 'i18n.core', 'rule-engine.engine', 'rules.entry', 'rules.findings'],
    'editor.ui.components.keyword-chips': ['domain.mod-content', 'editor.ui', 'i18n.react'],
    'editor.ui.components.sortable-list': ['editor.ui', 'i18n.react'],
    'editor.ui.components.text-code-editor': ['i18n.core', 'i18n.react'],
    'editor.domain': [
      'domain.assets',
      'domain.dymod',
      'domain.mod-content',
      'domain.opening',
      'domain.tavern',
      'rule-engine.engine',
      'rules.entry',
      'schema.canonical-json',
      'schema.text',
      'schema.versioned-envelope',
    ],
  },
  srcTopLevelRoots: ['packages/editor/src'],
  strictSourceRoots: ['packages/editor/src'],
} satisfies WorkspaceBoundaries;
